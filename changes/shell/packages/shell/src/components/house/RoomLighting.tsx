import { useId, useLayoutEffect, useState, type ReactNode } from "react";
import { LIGHTS, type Light } from "./StudyScene";

const schedule = [
	{ hour: 6, light: "day" },
	{ hour: 17, light: "dusk" },
	{ hour: 20, light: "night" },
] as const;

function atTime(now: Date) {
	const next = schedule.findIndex(({ hour }) => hour > now.getHours());
	const current = schedule[next <= 0 ? schedule.length - 1 : next - 1];
	const edge = new Date(now);
	// setHours uses the local calendar, including daylight-saving transitions.
	edge.setHours(
		next < 0 ? 24 + schedule[0].hour : schedule[next].hour,
		0,
		0,
		0,
	);
	return { light: current.light, delay: edge.getTime() - now.getTime() };
}

// Schedule a single boundary while the room is visible. The rendered palette
// must never become an edit, or change an individually switched lantern.
export function useRoomLight(manual: Light, auto = false) {
	const [current, setCurrent] = useState<Light>(() =>
		auto ? atTime(new Date()).light : manual,
	);
	useLayoutEffect(() => {
		if (!auto) return;
		let timer: number | undefined;
		function sync() {
			window.clearTimeout(timer);
			if (document.hidden) return;
			const { light, delay } = atTime(new Date());
			setCurrent(light);
			timer = window.setTimeout(sync, Math.max(1, delay));
		}
		sync();
		document.addEventListener("visibilitychange", sync);
		window.addEventListener("pageshow", sync);
		window.addEventListener("focus", sync);
		return () => {
			window.clearTimeout(timer);
			document.removeEventListener("visibilitychange", sync);
			window.removeEventListener("pageshow", sync);
			window.removeEventListener("focus", sync);
		};
	}, [auto]);
	return auto ? current : manual;
}

function Sky({ light }: { light: Light }) {
	const night = light === "night",
		dusk = light === "dusk";
	return (
		<svg viewBox="0 0 30 20" aria-hidden="true" className="nh-sky">
			<rect
				x="1"
				y="1"
				width="28"
				height="18"
				rx="5"
				fill={night ? "#31345d" : dusk ? "#e99072" : "#8cd6d5"}
			/>
			{night ? (
				<g fill="#fff1c7">
					<path d="M21 3a5 5 0 0 0 5 6 5 5 0 1 1-5-6" />
					<path d="M8 4l.7 1.8L11 6.5l-2.3.7L8 9l-.7-1.8L5 6.5l2.3-.7z" />
					<circle cx="13" cy="4" r=".8" />
				</g>
			) : (
				<circle cx={dusk ? 19 : 11} cy={dusk ? 11 : 7} r="4.1" fill="#fff1a2" />
			)}
			<path
				d="M1 14l6-4 5 3 4-2 7 4 6-3v2a5 5 0 0 1-5 5H6a5 5 0 0 1-5-5"
				fill={night ? "#686796" : dusk ? "#ad5362" : "#408b7d"}
			/>
			<path
				d="M4 18l9-4 4 1 6-3 6 2a5 5 0 0 1-5 5H6Z"
				fill={night ? "#9aabd7" : dusk ? "#793f5c" : "#235953"}
			/>
		</svg>
	);
}

export function RoomLighting({
	manual,
	auto = false,
	current,
	onChange,
	children,
}: {
	manual: Light;
	auto?: boolean;
	current: Light;
	onChange: (light: Light | "auto") => void;
	children: ReactNode;
}) {
	const id = useId();
	return (
		<>
			<div className="nh-light" role="group" aria-label="창밖 풍경과 미리보기">
				{schedule.map(({ light }) => (
					<button
						key={light}
						type="button"
						aria-pressed={!auto && light === manual}
						data-usage-event="room-lighting.on-change-ui1.click"
						onClick={() => {
							if (auto || manual !== light) onChange(light);
						}}
					>
						<Sky light={light} />
						{LIGHTS[light]}
					</button>
				))}
				<button
					type="button"
					aria-label="시간에 맞춰 자동 변경"
					aria-pressed={auto}
					aria-describedby={auto ? id : undefined}
					title="PC 시각에 맞춰 아침, 노을, 달밤으로 바꿉니다"
					data-usage-event="room-lighting.on-change-ui2.click"
					onClick={() => {
						if (!auto) onChange("auto");
					}}
				>
					<svg
						viewBox="0 0 24 24"
						aria-hidden="true"
						fill="none"
						stroke="currentColor"
						strokeWidth="1.8"
						strokeLinecap="round"
					>
						<circle cx="12" cy="12" r="9" />
						<path d="M12 6.5V12l4 2.5" />
					</svg>
					자동
				</button>
				{children}
			</div>
			{auto && (
				<div id={id} className="nh-clock-info">
					<span>PC 시각</span>
					{schedule.map(({ hour, light }) => (
						<span
							key={light}
							aria-current={light === current ? "time" : undefined}
						>
							{hour}시 {LIGHTS[light]}
						</span>
					))}
				</div>
			)}
		</>
	);
}
