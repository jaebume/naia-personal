import { memo } from "react";
import { useAvatarStore } from "../../stores/avatar";
import { VideoAvatarCanvas } from "../VideoAvatarCanvas";
import { HouseInterior } from "./HouseInterior";
import { useHouseVisit, VisitProps } from "./HouseVisit";
import "./house-room.css";

const Interior = memo(HouseInterior);
const noop = () => {};
const CastMember = memo(VideoAvatarCanvas);

// Keep the normal speech and expression renderer on the lead. Guests must
// never register their own speech renderer or steal the camera controls.
export default function DesktopStage({ members, home, busy }: {
	members: string[];
	home: boolean;
	busy: boolean;
}) {
	const speaking = useAvatarStore(s => s.isSpeaking);
	const motion = home && !busy && !speaking;
	const stage = useHouseVisit(members, motion);
	return (
		<div ref={stage} className="naia-companions" data-scene={home ? "house" : "media"}>
			{home && <Interior editing={false} onClose={noop} />}
			<div className="house-stage" data-count={members.length}>
				{members.map((model, index) => (
					<div className="house-seat" key={model}
						data-resting={motion ? model : undefined}
						style={{ "--seat": index } as React.CSSProperties}>
						<div className="house-character">
							<CastMember nvaModel={model} roomMood={index ? "neutral" : undefined} />
						</div>
					</div>
				))}
			</div>
			{home && <VisitProps />}
		</div>
	);
}
