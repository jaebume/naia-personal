package main

import "testing"

func TestReviewDeployment(t *testing.T) {
	g := &gate{}
	busy <- struct{}{}
	if g.reserveDeployment() {
		t.Fatal("shutdown with a job in progress")
	}
	<-busy
	g.job = &mobileJob{state: "unsaved"}
	if g.reserveDeployment() {
		t.Fatal("shutdown with the only copy of an answer in memory")
	}
	g.job.state = "done"
	if !g.reserveDeployment() {
		t.Fatal("idle app refused shutdown")
	}
	defer func() { <-busy }()
	select {
	case busy <- struct{}{}:
		t.Fatal("accepted a new job after acknowledging shutdown")
	default:
	}
}
