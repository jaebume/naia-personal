import { memo, useLayoutEffect, useRef } from "react";

export const LIGHTS = { day: "아침", dusk: "노을", night: "달밤" };
export type Light = keyof typeof LIGHTS;

const palettes = {
	day: [
		"#80b5c1",
		"#faedc8",
		"#fff6d1",
		"#bdccbc",
		"#89aca4",
		"#4e8880",
		"#376965",
		"#92bbb0",
		"#e4ae82",
	],
	dusk: [
		"#866b99",
		"#fac3ac",
		"#ffe1a0",
		"#cf9e9b",
		"#a58090",
		"#725f80",
		"#514462",
		"#b18094",
		"#ec8650",
	],
	night: [
		"#182344",
		"#54749d",
		"#e0ecf4",
		"#516587",
		"#364b6d",
		"#223955",
		"#18283d",
		"#2e5377",
		"#84689f",
	],
};
const spines = [
	"#425e5d",
	"#84634d",
	"#a34e3e",
	"#775767",
	"#cf9a65",
	"#4d606d",
	"#875338",
	"#588178",
];

function Books({ seed }: { seed: number }) {
	return (
		<>
			{Array.from({ length: 10 }, (_, i) => {
				const n = seed * 37 + i * 57;
				const h = 70 + (n % 37);
				return (
					<g key={n} transform={`translate(${i * 19} ${112 - h})`}>
						<rect
							y="1"
							width="18"
							height={h}
							rx="2"
							fill={spines[n % 8]}
							stroke="#321e1a"
							strokeWidth="2"
						/>
						<path
							d={`M3 3V${h}M1 7H16M1 ${h - 9}H16M1 ${h - 6}H16`}
							stroke="#eaba78"
							opacity=".57"
						/>
						<path
							d={`M15 2V${h}`}
							stroke="#1e1211"
							strokeWidth="3"
							opacity=".24"
						/>
						{i % 3 !== 1 && (
							<rect
								x="6"
								y="11"
								width="6"
								height={15 + (n % 14)}
								rx="1"
								fill="#edd4a2"
								opacity=".81"
							/>
						)}
					</g>
				);
			})}
		</>
	);
}

function BookWall({ id, side }: { id: string; side: number }) {
	return (
		<g transform={side ? "translate(1600 0) scale(-1 1)" : undefined}>
			<path d="M0 0H246V666L0 725Z" fill={`url(#${id}oak)`} />
			<path d="M0 41H217V634L0 676Z" fill="#301f24" />
			{[88, 217, 346, 475].map((y, i) => (
				<g key={y} transform={`translate(4 ${y})`}>
					<rect
						x="0"
						y="-18"
						width="213"
						height="118"
						fill={`url(#${id}alcove)`}
					/>
					{(side + i) % 3 !== 2 ? (
						<Books seed={i + side + 1} />
					) : (
						<g>
							{["#75544e", "#456363", "#b57b52", "#5c544f"].map((c, j) => (
								<g key={c} transform={`translate(${j * 5} ${91 - j * 21})`}>
									<rect
										width="104"
										height="21"
										rx="3"
										fill={c}
										stroke="#362126"
										strokeWidth="2"
									/>
									<path d="M7 5H101V17H7Z" fill="#ddb886" />
									<path d="M8 7H100M8 12H96" stroke="#97644e" opacity=".65" />
								</g>
							))}
							<path
								d="M147 110C124 96 130 68 152 56Q157 49 150 38H178Q171 49 176 55C201 70 204 96 182 110Z"
								fill={`url(#${id}jade)`}
							/>
							<path
								d="M149 39H180M144 104H186"
								stroke="#ddbd7c"
								strokeWidth="4"
							/>
						</g>
					)}
					<path d="M-5 112H217V131H-5Z" fill={`url(#${id}oak)`} />
					<path
						d="M-5 112H217M-5 126H217"
						stroke="#dfa061"
						strokeWidth="3"
						opacity=".71"
					/>
				</g>
			))}
			<path d="M0 605L213 596V657L0 689Z" fill={`url(#${id}oak)`} />
			<path
				d="M0 615L202 605V647L0 677M100 610V662"
				fill="none"
				stroke="#462626"
				strokeWidth="4"
			/>
			{[79, 122].map((x) => (
				<circle
					key={x}
					cx={x}
					cy="631"
					r="7"
					fill="#d6a06b"
					stroke="#4a2522"
					strokeWidth="3"
				/>
			))}
			<rect x="210" y="44" width="48" height="628" fill={`url(#${id}column)`} />
			<rect
				x="210"
				y="44"
				width="48"
				height="628"
				fill={`url(#${id}pillarGlow)`}
				opacity=".88"
			/>
			<path
				d="M216 83V653H251V83M222 86V647H245V86"
				stroke="#dcb371"
				strokeWidth="2"
				opacity=".54"
				fill="none"
			/>
			<path d="M0 0H282L261 60H207L193 80H0Z" fill={`url(#${id}oak)`} />
			<path d="M0 47H270M0 56H264M0 71H193" stroke="#cb8c50" strokeWidth="3" />
		</g>
	);
}

function Branch({ id }: { id: string }) {
	return (
		<g>
			<path
				d="M0 68Q94 111 144 143L215 131L288 81L228 131L319 150L409 126L334 161L386 191L449 192L384 201L314 165L201 150L157 168L260 238L340 251L405 227L345 260L381 294L334 270L268 256L318 339L352 361L309 345L249 258L149 192L74 185L0 212Z"
				fill="#4a3635"
			/>
			<path
				d="M70 100Q116 120 148 152L216 138L306 156M199 204L246 241L313 250"
				stroke="#986548"
				strokeWidth="4"
				fill="none"
			/>
			{[
				[142, 117],
				[218, 136],
				[271, 87],
				[314, 150],
				[369, 129],
				[411, 128],
				[402, 194],
				[341, 255],
				[409, 231],
				[270, 241],
				[203, 180],
				[316, 337],
				[339, 362],
				[381, 285],
				[130, 213],
			].map(([x, y], i) => (
				<g
					key={x}
					transform={`translate(${x} ${y}) rotate(${i * 53}) scale(${0.7 + (i % 3) * 0.19})`}
				>
					<path
						d="M-4 11Q-52 10 -52 -24Q-10 -31 -4 11M2 -3Q9 -45 38 -45Q41 -17 2 -3"
						fill="#647868"
					/>
					<use href={`#${id}plum`} x="-16" y="-14" />
					<use href={`#${id}plum`} x="14" y="3" />
					<use href={`#${id}plum`} x="-10" y="19" />
				</g>
			))}
		</g>
	);
}

export const StudyScene = memo(function StudyScene({
	id,
	light,
}: { id: string; light: Light }) {
	const [sky, haze, sun, far, mid, near, pine, water, glow] = palettes[light];
	const paint = (name: string) => `url(#${id}${name})`;
	const night = light === "night";
	const dusk = light === "dusk";
	const disk = useRef<SVGGElement>(null);
	// The panorama fills the room, but its sun and moon should stay circular.
	// Scale a single group in place, without rendering the scene on each resize.
	useLayoutEffect(() => {
		const node = disk.current;
		const scene = node?.ownerSVGElement;
		if (!node || !scene) return;
		function fit({ width, height }: DOMRectReadOnly) {
			if (!width || !height) return;
			const ratio = width / 1600 / (height / 1000);
			node?.setAttribute(
				"transform",
				`scale(${Math.min(1, 1 / ratio)} ${Math.min(1, ratio)})`,
			);
		}
		fit(scene.getBoundingClientRect());
		if (typeof ResizeObserver === "undefined") return;
		const observer = new ResizeObserver(([entry]) => fit(entry.contentRect));
		observer.observe(scene);
		return () => observer.disconnect();
	}, []);
	return (
		<svg
			className="nh-scene"
			viewBox="0 0 1600 1000"
			preserveAspectRatio="none"
			aria-hidden="true"
		>
			<defs>
				<radialGradient id={id + "disk"} cx=".39" cy=".33" r=".68">
					<stop stopColor="#fffdee" />
					<stop
						offset=".72"
						stopColor={night ? "#fff2cc" : dusk ? "#ffdf87" : sun}
					/>
					<stop
						offset="1"
						stopColor={night ? "#cedfff" : dusk ? "#ffaa53" : "#ffe6a4"}
					/>
				</radialGradient>
				<linearGradient id={id + "veil"} x2="0" y2="1">
					<stop stopColor="#0d1942" stopOpacity=".36" />
					<stop offset=".22" stopColor="#0d1942" stopOpacity=".1" />
					<stop offset=".49" stopColor="#0d1942" stopOpacity=".39" />
				</linearGradient>
				{[
					["sky", sky, haze, sun],
					["lake", water, haze, water],
					["oak", "#b8724a", "#7d4730", "#43222a"],
					["plank", "#835039", "#d19766", "#7a3f2f"],
					["alcove", "#21181b", "#38232a", "#68412f"],
				].map(([key, a, b, c]) => (
					<linearGradient key={key} id={id + key} x2="0" y2="1">
						<stop stopColor={a} />
						<stop offset=".66" stopColor={b} />
						<stop offset="1" stopColor={c} />
					</linearGradient>
				))}
				<linearGradient id={`${id}column`}>
					<stop stopColor="#412023" />
					<stop offset=".21" stopColor="#884c34" />
					<stop offset=".54" stopColor="#a6603b" />
					<stop offset=".89" stopColor="#583131" />
					<stop offset="1" stopColor="#d99258" />
				</linearGradient>
				<linearGradient id={`${id}jade`}>
					<stop stopColor="#396b63" />
					<stop offset=".34" stopColor="#e1e7bf" />
					<stop offset=".74" stopColor="#74aea1" />
					<stop offset="1" stopColor="#396366" />
				</linearGradient>
				<radialGradient id={`${id}aura`}>
					<stop stopColor={sun} stopOpacity=".96" />
					<stop offset="1" stopColor={sun} stopOpacity="0" />
				</radialGradient>
				<radialGradient id={`${id}edge`}>
					<stop offset=".42" stopColor="#301729" stopOpacity="0" />
					<stop offset="1" stopColor="#1f1525" stopOpacity=".51" />
				</radialGradient>
				<linearGradient id={`${id}beam`} x2=".25" y2="1">
					<stop stopColor={sun} stopOpacity=".57" />
					<stop offset="1" stopColor={sun} stopOpacity="0" />
				</linearGradient>
				{/* Rounds the flat oak posts into lit, lathe-turned columns. */}
				<linearGradient id={`${id}pillarGlow`} x2="1" y2="0">
					<stop offset="0" stopColor="#24110f" stopOpacity=".6" />
					<stop offset=".2" stopColor="#ffe6ac" stopOpacity=".52" />
					<stop offset=".48" stopColor="#ffe6ac" stopOpacity="0" />
					<stop offset=".8" stopColor="#ffe6ac" stopOpacity=".3" />
					<stop offset="1" stopColor="#1b0d0c" stopOpacity=".65" />
				</linearGradient>
				{/* A warm pool of reflected window light settling on the lacquered floor. */}
				<linearGradient id={`${id}floorSheen`} x2="0" y2="1">
					<stop offset="0" stopColor={sun} stopOpacity={night ? 0.07 : dusk ? 0.22 : 0.3} />
					<stop offset=".55" stopColor={sun} stopOpacity="0" />
				</linearGradient>
				<filter
					id={`${id}blurS`}
					x="-60%"
					y="-60%"
					width="220%"
					height="220%"
				>
					<feGaussianBlur stdDeviation="9" />
				</filter>
				<pattern
					id={`${id}lattice`}
					width="54"
					height="54"
					patternUnits="userSpaceOnUse"
				>
					<path
						d="M0 0H54V54H0ZM11 11H43V43H11ZM0 27H11M43 27H54M27 0V11M27 43V54"
						stroke="#5b3429"
						fill="none"
						strokeWidth="4"
					/>
				</pattern>
				<g id={`${id}plum`}>
					{[0, 72, 144, 216, 288].map((a, i) => (
						<path
							key={a}
							transform={`rotate(${a})`}
							d="M0 1Q-16 -9 -6 -16Q-2 -18 0 -15Q5 -19 8 -13Q11 -6 0 1"
							fill={["#f1a490", "#ffe6d5", "#fff1dc", "#ffc3b3", "#dd847b"][i]}
						/>
					))}
					<circle r="5" fill="#ce6650" />
					<circle r="2" fill="#ffe3a2" />
				</g>
				<g id={`${id}pine`}>
					<path
						d="M0 1L-4 -40L-21 -32L-11 -46L-29 -45Q-19 -51 -5 -68L-20 -63L-8 -80L-16 -75L-1 -111L7 -89L18 -74L10 -75L23 -57L10 -60L29 -42L14 -44L22 -35L4 -38L4 1Z"
						fill="currentColor"
					/>
				</g>
				<g id={`${id}roof`}>
					<path d="M-78 1V59H78V1Z" fill="#895448" />
					<path
						d="M-59 12V55M-27 12V55M27 12V55M59 12V55"
						stroke="#ffcc90"
						strokeWidth="18"
					/>
					<path
						d="M-117 -16Q-81 -1 -26 -35L0 -55L25 -35Q84 1 117 -16L94 6Q-2 17 -95 6Z"
						fill="#3a5256"
					/>
					<path
						d="M-118 -18Q-102 10 0 7Q102 10 118 -18"
						fill="none"
						stroke="#d9ab76"
						strokeWidth="5"
					/>
				</g>
			</defs>
			<path fill={paint("sky")} d="M0 0H1600V573H0Z" />
			{night &&
				Array.from({ length: 55 }, (_, i) => (
					<circle
						key={305 + ((i * 113) % 988)}
						cx={305 + ((i * 113) % 988)}
						cy={125 + ((i * 91) % 215)}
						r={i % 3 === 0 ? 2 : 1.2}
						fill="#fff0be"
						opacity=".78"
					/>
				))}
			<g transform={`translate(1015 ${dusk ? 276 : 216})`}>
				<g ref={disk}>
					<circle
						r="193"
						fill={paint("aura")}
						opacity={night ? ".46" : ".68"}
					/>
					<circle r="58" fill={paint("disk")} />
					{night && (
						<g fill="#a5b0d1" opacity=".24">
							<path d="M-37-30q18-14 25 1l-3 9 20 4-5 14-22 4 1 15-17-5-8-18 9-9Z" />
							<path d="M9 8l12-10 17 7-5 11 5 9-14 11-11-7 4-10Z" />
							<circle cx="20" cy="-28" r="7" />
							<circle cx="-14" cy="34" r="6" />
							<circle cx="4" cy="29" r="3" />
							<circle cx="-8" cy="23" r="3" />
						</g>
					)}
				</g>
			</g>
			{night && (
				<g fill="#ffedbf">
					<path d="M821 162l2 10 8 2-8 2-2 10-2-10-8-2 8-2ZM691 216l1.5 7 6 1.5-6 1.5-1.5 7-1.5-7-6-1.5 6-1.5ZM882 237l1.5 6 5 1.5-5 1.5-1.5 6-1.5-6-5-1.5 5-1.5Z" />
					<path
						d="M742 170l78 4 57 24 40-34M820 174l-27 46-51 12"
						fill="none"
						stroke="#ffefcb"
						strokeWidth="1.1"
						opacity=".3"
					/>
					{[
						[742, 170],
						[877, 198],
						[917, 164],
						[793, 220],
						[742, 232],
					].map(([x, y]) => (
						<circle key={y} cx={x} cy={y} r="2.7" />
					))}
				</g>
			)}
			{dusk && (
				<path
					fill="#ffd48f"
					opacity=".74"
					d="M784 280q111-6 153-4t58-5l137 11ZM672 202l101-11 66 10Z"
				/>
			)}
			{!night && (
				<g fill="#fff5d9" opacity=".6">
					<path d="M465 184Q515 175 529 167T591 167Q629 132 679 162Q700 155 727 170L871 184Z" />
					<path d="M744 256Q784 248 820 251Q837 226 870 237Q890 193 948 240L1105 256Z" />
				</g>
			)}
			<path
				fill={far}
				d="M155 225L320 239L420 206L519 245L596 211L684 290L770 328L900 274L947 308L989 297L1070 325L1198 216L1390 286V529H155Z"
			/>
			<path
				fill={haze}
				opacity=".35"
				d="M596 211L686 291L767 327L664 307L637 275L601 258L551 273ZM1198 216L1083 341L1135 318L1142 291Z"
			/>
			<path
				fill={mid}
				d="M188 236L379 236Q473 324 558 332L636 305L714 348L819 384L889 369L994 400L1143 323L1212 309L1317 265V516H188Z"
			/>
			<path
				fill={haze}
				opacity=".58"
				d="M283 352Q498 370 565 357T712 368L614 377L880 408L1057 387L1139 401L843 435L309 409Z"
			/>
			<path
				fill={near}
				d="M156 327L370 285L544 394L649 400L759 451L936 470L1091 424L1240 341L1434 315V505H156Z"
			/>
			<g transform="translate(1095 392)">
				<use href={`#${id}roof`} />
				<use href={`#${id}roof`} transform="translate(0 -49) scale(.7)" />
			</g>
			{Array.from({ length: 40 }, (_, i) => {
				const x = 231 + i * 30;
				return (
					<use
						key={x}
						href={`#${id}pine`}
						transform={`translate(${x} ${498 - Math.abs(800 - x) * 0.102}) scale(${0.32 + ((i * 7) % 13) / 21})`}
						color={pine}
					/>
				);
			})}
			<path
				fill={pine}
				d="M230 377Q507 420 593 459Q801 515 991 453L1400 386V508H230Z"
			/>
			<path fill={paint("lake")} d="M177 486H1400V610H177Z" />
			{Array.from({ length: 38 }, (_, i) => (
				<path
					key={348 + ((i * 181) % 850)}
					d={`M${348 + ((i * 181) % 850)} ${490 + ((i * 41) % 96)}h${23 + ((i * 19) % 74)}`}
					stroke={sun}
					opacity=".63"
					strokeWidth={1 + (i % 3)}
				/>
			))}
			{light !== "day" && (
				<path
					fill="none"
					stroke={night ? "#fff8cc" : "#ffcf79"}
					opacity=".84"
					strokeWidth="3"
					strokeLinecap="round"
					d="M1003 491h31m-62 7h82m-57 9h35m-66 7h44m17-2h38m-71 27h49m-103 11h61m15 3h52"
				/>
			)}
			{!night && (
				<g fill="none" stroke={pine} strokeWidth="4" strokeLinecap="round">
					<path d="M722 221Q742 213 753 227Q765 206 781 206M808 196Q822 192 830 201Q835 190 849 190M755 172Q764 171 773 175Q781 163 793 166" />
				</g>
			)}
			<g transform="translate(212 47) scale(.9 .92)">
				<Branch id={id} />
			</g>
			<g transform="translate(1325 36) scale(-.6 .7)">
				<Branch id={id} />
			</g>
			{/* The terrace rails, window casings and exposed beams. */}
			<rect y="564" width="1600" height="105" fill={paint("oak")} />
			<rect x="243" y="519" width="1110" height="13" fill="#885445" />
			{Array.from({ length: 20 }, (_, i) => 287 + i * 54).map((x) => (
				<rect key={x} x={x} y="531" width="8" height="41" fill="#73473c" />
			))}
			<path d="M237 565H1364V582H237Z" fill="#45272a" />
			<path
				d="M237 566H1364M237 594H1364M237 651H1364"
				stroke="#d89559"
				strokeWidth="4"
			/>
			{[0, 1].map((side) => (
				<g
					key={side}
					transform={side ? "translate(1600 0) scale(-1 1)" : undefined}
				>
					<rect
						x="246"
						width="153"
						height="659"
						fill="#f1cd8a"
						fillOpacity=".75"
					/>
					<rect x="246" width="153" height="659" fill={paint("lattice")} />
					<rect x="389" width="31" height="659" fill={paint("column")} />
					<rect
						x="389"
						width="31"
						height="659"
						fill={`url(#${id}pillarGlow)`}
						opacity=".82"
					/>
					<path
						d="M260 505H399M260 525H399M260 569H399M260 585H399"
						stroke="#64322a"
						strokeWidth="9"
					/>
					<rect x="253" y="610" width="150" height="49" fill={paint("oak")} />
					<path d="M404 108H573V119H529L473 162V193H409Z" fill={paint("oak")} />
					<path
						d="M413 124H502L476 144L439 155L418 179Z"
						fill={paint("lattice")}
						stroke="#cb9362"
						strokeWidth="3"
					/>
					<rect x="634" width="16" height="570" fill={paint("column")} />
					<rect
						x="634"
						width="16"
						height="570"
						fill={`url(#${id}pillarGlow)`}
						opacity=".78"
					/>
					<path
						d="M453 657V605H627V653M677 657V605H793V653"
						stroke="#42222a"
						fill="none"
						strokeWidth="4"
					/>
				</g>
			))}
			<rect width="1600" height="116" fill={paint("oak")} />
			<rect y="37" width="1600" height="64" fill="#385651" />
			<rect y="37" width="1600" height="64" fill={paint("lattice")} />
			<path
				d="M0 37H1600M0 99H1600M0 112H1600"
				stroke="#d6a262"
				strokeWidth="4"
			/>
			<path d="M0 658H1600V1000H0Z" fill={paint("plank")} />
			<rect
				x="0"
				y="658"
				width="1600"
				height="230"
				fill={`url(#${id}floorSheen)`}
			/>
			{Array.from({ length: 17 }, (_, i) => {
				const dx = (i - 8) * 116;
				return (
					<path
						key={dx}
						d={`M${800 + dx} 659L${800 + dx * 2.5} 1000`}
						stroke="#673629"
						strokeWidth="3"
						opacity=".54"
					/>
				);
			})}
			{[663, 688, 723, 772, 842, 942].map((y) => (
				<g key={y}>
					<path
						d={`M0 ${y}H1600`}
						stroke="#452830"
						strokeWidth="3"
						opacity=".68"
					/>
					<path
						d={`M0 ${y + 3}H1600`}
						stroke="#ffd994"
						strokeWidth="2"
						opacity=".58"
					/>
				</g>
			))}
			{Array.from({ length: 64 }, (_, i) => (
				<path
					key={(i * 347) % 1600}
					d={`M${(i * 347) % 1600} ${669 + ((i * 163) % 340)}q22 -4 67 1t92 0`}
					stroke="#6a3927"
					fill="none"
					strokeWidth="2"
					opacity=".25"
				/>
			))}
			<path
				d="M76 663H1486L1258 1000H73ZM644 667L302 1000H344L682 667Z"
				fill={sun}
				fillRule="evenodd"
				opacity=".2"
			/>
			<BookWall id={id} side={0} />
			<BookWall id={id} side={1} />
			<path
				d="M981 118H1179L771 951L290 988ZM687 119H742L295 862L138 914Z"
				fill={paint("beam")}
				opacity={night ? 0.21 : 0.46}
			/>
			<rect width="1600" height="1000" fill={paint("edge")} />
			{light !== "day" && (
				<rect
					width="1600"
					height="1000"
					fill={night ? paint("veil") : "#894256"}
					opacity={night ? 1 : 0.12}
				/>
			)}
			<ellipse
				cx="960"
				cy="742"
				rx="578"
				ry="210"
				fill={paint("aura")}
				opacity=".14"
				filter={`url(#${id}blurS)`}
			/>
			{/* Soft contact shadows anchoring the alcove shelving to the floor. */}
			<ellipse
				cx="130"
				cy="664"
				rx="150"
				ry="20"
				fill="#140b0c"
				opacity=".3"
				filter={`url(#${id}blurS)`}
			/>
			<ellipse
				cx="1470"
				cy="664"
				rx="150"
				ry="20"
				fill="#140b0c"
				opacity=".3"
				filter={`url(#${id}blurS)`}
			/>
			<path
				d="M0 0H1600V51L1382 32L1308 20H291L229 43L0 60Z"
				fill="#281a21"
				opacity=".45"
			/>
			<ellipse cx="991" cy="195" rx="311" ry="185" fill={glow} opacity=".045" />
		</svg>
	);
});
