package main

import (
	"context"
	"os"
	"sort"
	"strings"
	"sync"
	"syscall"
	"time"
)

// Cache only the authenticated listing fields. Never use this index to validate a
// write, to build model context, or to return the text of a changed session.
const catalogLimit = 4096
const catalogTTL = 90 * time.Second

type listingEntry struct {
	summary transcript
	stamp   syscall.Win32FileAttributeData
	checked time.Time
}
type historyIndex struct {
	mu    sync.Mutex
	root  string
	items map[string]listingEntry
}

var phoneIndex historyIndex

// Serialize directory walks. Reconcile deletions on every poll,
// including when the folder is empty. Windows directory entries already carry
// the creation and last-write timestamps, attributes and size.
func (idx *historyIndex) scan(ctx context.Context, d *os.Root, selected string, force bool, read func(*os.Root, string) (transcript, error)) ([]transcript, transcript, error) {
	idx.mu.Lock()
	defer idx.mu.Unlock()
	var fresh transcript
	if err := ctx.Err(); err != nil {
		return nil, fresh, err
	}
	dir, err := d.Open(".")
	if err != nil {
		return nil, fresh, err
	}
	defer dir.Close()
	files, err := dir.ReadDir(-1)
	if err != nil {
		return nil, fresh, err
	}
	if idx.root != d.Name() {
		idx.root = d.Name()
		idx.items = nil
	}
	next := make(map[string]listingEntry, min(len(files), catalogLimit))
	list := make([]transcript, 0, min(len(files), catalogLimit))
	for i, file := range files {
		if err := ctx.Err(); err != nil {
			return nil, transcript{}, err
		}
		id, ok := strings.CutSuffix(file.Name(), ".jsonl")
		if !ok || !sessionPattern.MatchString(id) || !file.Type().IsRegular() {
			continue
		}
		info, err := file.Info()
		if err != nil || info.Size() <= 0 || info.Size() > transcriptLimit {
			continue
		}
		attr, ok := info.Sys().(*syscall.Win32FileAttributeData)
		if !ok || attr.FileAttributes&syscall.FILE_ATTRIBUTE_REPARSE_POINT != 0 {
			continue
		}
		stamp := *attr
		stamp.LastAccessTime = syscall.Filetime{}
		entry, hit := idx.items[id]
		// Spread periodic validation of unchanged inactive files over twelve
		// phone polls. Changed timestamps and sizes are always handled now.
		ttl := catalogTTL
		if id != selected {
			ttl += time.Duration(i%12) * 8 * time.Second
		}
		if (force && selected == id) || !hit || entry.stamp != stamp || time.Since(entry.checked) >= ttl {
			t, err := read(d, id)
			if err != nil {
				continue
			}
			if id == selected || (selected == "latest" && (t.Updated > fresh.Updated || t.Updated == fresh.Updated && t.ID > fresh.ID)) {
				fresh = t
			}
			t.Rows = nil
			entry = listingEntry{summary: t, stamp: stamp, checked: time.Now()}
		}
		list = append(list, entry.summary)
		if len(next) < catalogLimit {
			next[id] = entry
		}
	}
	idx.items = next
	sort.Slice(list, func(i, j int) bool {
		if list[i].Updated == list[j].Updated {
			return list[i].ID > list[j].ID
		}
		return list[i].Updated > list[j].Updated
	})
	return list, fresh, nil
}
