import { memo } from "react";
import type { Light } from "./StudyScene";

const palette = {
	day: [
		"#6fa8c5",
		"#c4e4eb",
		"#fff2cf",
		"#ffefb7",
		"#90abb8",
		"#7291a3",
		"#4f7080",
		"#f8e4c3",
		"#cca379",
		"#986948",
	],
	dusk: [
		"#61598b",
		"#e78d87",
		"#ffcc87",
		"#ffe98b",
		"#ad7283",
		"#7c627b",
		"#514f68",
		"#e8b285",
		"#b57852",
		"#704641",
	],
	night: [
		"#101d42",
		"#264978",
		"#986587",
		"#fff6d7",
		"#43577a",
		"#304465",
		"#182c46",
		"#8a7380",
		"#66525b",
		"#362d3d",
	],
} as const;
const seq = (n: number) => Array.from({ length: n }, (_, i) => i);
const rand = (i: number) => Math.abs(Math.sin(i * 132.631 + 535.9));
export const OfficeScene = memo(function OfficeScene({
	id,
	light,
}: { id: string; light: Light }) {
	const [sky, air, haze, sun, far, mid, near, wall, floor, oak] =
		palette[light];
	const p = (key: string) => "url(#" + id + key + ")";
	const night = light === "night",
		day = light === "day";
	const wood = night ? "#503234" : "#8c5133",
		edge = night ? "#1c1c2c" : "#37292b";
	const glow = night ? "#ffcf7d" : "#fff0bf";
	const sx = night ? 1032 : day ? 1095 : 1055,
		sy = night ? 218 : day ? 226 : 385;
	return (
		<svg viewBox="0 0 1600 1000" preserveAspectRatio="none" aria-hidden="true">
			<defs>
				{[
					["sky", sky, air, haze],
					["river", air, haze, mid],
					["wall", oak, wall, wall],
					["floor", oak, floor, oak],
					["oak", wood, night ? "#734539" : "#bd8251", wood],
					["pot", "#c8b89c", "#fff3d5", "#998264"],
					["steel", "#584141", "#b48659", "#513839"],
					["pane", "#ffffff", "#a0cdda", "#fff9e2"],
					["ceiling", edge, "#82503c", wood],
					["sea", "#315762", "#638281", "#dabc8d"],
				].map(([key, a, b, c]) => (
					<linearGradient
						key={key}
						id={id + key}
						x2={["pot", "steel", "oak"].includes(key) ? 1 : 0}
						y2={["pot", "steel", "oak"].includes(key) ? 0 : 1}
					>
						<stop stopColor={a} />
						<stop offset=".6" stopColor={b} />
						<stop offset="1" stopColor={c} />
					</linearGradient>
				))}
				<radialGradient id={id + "haze"}>
					<stop stopColor={sun} stopOpacity=".88" />
					<stop offset="1" stopColor={sun} stopOpacity="0" />
				</radialGradient>
				<radialGradient id={id + "warm"}>
					<stop stopColor="#ffd389" stopOpacity=".67" />
					<stop offset="1" stopColor="#f19a40" stopOpacity="0" />
				</radialGradient>
				<linearGradient id={id + "cast"} x2="0" y2="1">
					<stop stopColor={sun} stopOpacity={night ? 0.11 : 0.6} />
					<stop offset="1" stopColor={sun} stopOpacity="0" />
				</linearGradient>
				<pattern
					id={id + "grid"}
					width="10"
					height="14"
					patternUnits="userSpaceOnUse"
				>
					<path
						d="M1 3h6v5H1Z"
						fill={day ? "#edfaff" : "#ffe493"}
						opacity={day ? 0.36 : 0.8}
					/>
				</pattern>
				<pattern
					id={id + "slat"}
					width="16"
					height="100"
					patternUnits="userSpaceOnUse"
				>
					<rect width="16" height="100" fill={edge} />
					<rect width="12" height="100" fill={p("oak")} />
				</pattern>
				<clipPath id={id + "glass"}>
					<rect x="268" y="68" width="1030" height="610" rx="4" />
				</clipPath>
			</defs>
			<rect width="1600" height="1000" fill={p("wall")} />
			<path d="M0 0h1600l-270 103H244Z" fill={p("ceiling")} />
			<path
				d="M0 8l271 81h1040l289-85"
				fill="none"
				stroke={glow}
				strokeWidth="5"
			/>
			<path d="M0 0h1600v19H0Z" fill={edge} />
			<rect x="226" y="57" width="1106" height="653" fill={edge} />
			<g clipPath={p("glass")}>
				<rect x="260" y="56" width="1060" height="644" fill={p("sky")} />
				{night
					? seq(75).map((i) => (
							<circle
								key={i}
								cx={270 + rand(i + 4) * 1030}
								cy={70 + rand(300 + i) * 310}
								r={0.6 + rand(i) * 1.45}
								fill="#fff7d8"
								opacity={rand(i + 628)}
							/>
						))
					: [
							[351, 179, 1.2],
							[758, 253, 0.86],
							[1162, 160, 0.64],
							[575, 333, 0.62],
						].map(([x, y, k]) => (
							<path
								key={x}
								transform={`translate(${x} ${y}) scale(${k})`}
								d="M-137 13q35-9 52-5Q-55-23-29-14Q1-53 39-11Q68-15 80 3L142 11Z"
								fill="#fff7e2"
								opacity=".42"
							/>
						))}
				<circle cx={sx} cy={sy} r={night ? 112 : 239} fill={p("haze")} />
				<circle cx={sx} cy={sy} r={night ? 32 : 50} fill={sun} />
				{!night &&
					[0, 1, 2].map((i) => (
						<path
							key={i}
							transform={`translate(${671 + i * 50} ${177 - i * 15 + i * i * 10}) scale(${0.85 - i * 0.16})`}
							d="M-21-5Q-6-5 0 4Q6-6 21-6Q6-1 0 9Q-10 0-21-5"
							fill={near}
						/>
					))}
				<path
					d="M217 430L333 376L398 383L514 313L624 388L743 355L876 434L1045 379L1100 389L1230 304L1370 411V610H230Z"
					fill={far}
					opacity=".48"
				/>
				<path
					d="M214 428Q312 440 408 383T583 395T815 464Q1000 370 1122 429T1390 405V580H220Z"
					fill={mid}
					opacity=".58"
				/>
				<g transform="translate(484 357)" fill={mid}>
					<path d="M-6 32L-3-66H3L6 32M-12-68L-15-87H15L12-68M-6-88L-3-100H3L6-88M-2-99V-153H2V-99" />
					<rect x="-15" y="-80" width="30" height="4" fill={glow} />
					<circle cy="-153" r="3" fill="#ff7056" />
				</g>
				{[far, mid, near].map((color, k) => (
					<g key={k}>
						{seq(37).map((i) => {
							const w = 21 + rand(i + 12 * k) * 28,
								h = 28 + Math.pow(rand(i * 7 + k * 61), 4) * 104 + k * 10;
							return (
								<g
									key={i}
									transform={`translate(${237 + i * 30 + k * 11} ${470 + 44 * k - h})`}
								>
									<rect width={w} height={h} fill={color} />
									<path
										d={`M0 0h${w * 0.23}v${h}H0Z`}
										fill="#121635"
										opacity=".22"
									/>
									<rect
										x="6"
										y="6"
										width={w - 9}
										height={h - 8}
										fill={p("grid")}
										opacity={0.08 + rand(i * 82 + k) * 0.61}
									/>
									{i % 4 === 0 && (
										<rect
											x="3"
											y="-8"
											width={w * 0.45}
											height="9"
											fill={color}
										/>
									)}
								</g>
							);
						})}
					</g>
				))}
				<path
					d="M921 545Q927 378 944 285L953 279Q967 366 970 545Z"
					fill={mid}
				/>
				<path
					d="M925 538Q935 377 945 311L945 535ZM952 306L958 529H967Z"
					fill={p("grid")}
				/>
				<rect x="245" y="557" width="1100" height="128" fill={p("river")} />
				<ellipse
					cx={sx}
					cy="622"
					rx="98"
					ry="86"
					fill={p("haze")}
					opacity=".56"
				/>
				{seq(60).map((i) => (
					<path
						key={i}
						d={`M${266 + rand(i) * 1002} ${564 + rand(i + 456) * 95}h${11 + rand(i + 26) * 31}`}
						stroke={glow}
						opacity=".54"
						strokeWidth={(i % 3) + 1}
					/>
				))}
				<g stroke={near} fill="none">
					<path d="M256 578L1325 596" strokeWidth="8" />
					{seq(13).map((i) => (
						<path
							key={i}
							transform={`translate(${254 + i * 85} ${578 + 1.4 * i})`}
							d="M0 30V0Q42-55 85 1V30"
							strokeWidth="4"
						/>
					))}
				</g>
				<path
					d="M245 588Q435 630 710 655Q1048 631 1344 589V710H245Z"
					fill={near}
				/>
				<path
					d="M430 63h118L309 643h-63ZM590 65h29L379 673h-30ZM1221 64h52l-252 607h-47Z"
					fill={p("pane")}
					opacity={night ? 0.036 : 0.18}
				/>
			</g>
			{[267, 535, 792, 1050, 1294].map((x, i) => (
				<g key={x} transform={`translate(${x} 55)`}>
					<path d="M0 0v634" stroke="#202731" strokeWidth={i % 2 ? 14 : 20} />
					<path
						d="M7 0v634"
						stroke={night ? "#615055" : "#a68769"}
						strokeWidth="3"
					/>
				</g>
			))}
			<rect x="239" y="63" width="1086" height="45" fill={p("oak")} />
			{seq(6).map((i) => (
				<rect
					key={i}
					x="243"
					width="1078"
					height="4"
					y={70 + 7 * i}
					fill="#3b2931"
					opacity=".75"
				/>
			))}
			<rect x="247" y="651" width="1075" height="54" fill={p("oak")} />
			<rect x="238" y="646" width="1098" height="10" rx="2" fill={edge} />
			<rect x="0" y="59" width="255" height="657" fill={p("slat")} />
			<rect x="1314" y="53" width="286" height="651" fill={p("slat")} />
			<g transform="translate(36 192)">
				<rect x="-8" y="-8" width="189" height="247" fill={edge} />
				<rect width="173" height="231" fill="#f4e6cc" />
				<rect x="12" y="12" width="149" height="207" fill="#ebd4b3" />
				<circle cx="102" cy="81" r="44" fill="#c66843" />
				<path d="M12 192Q52 77 106 141L161 93V219H12" fill="#315957" />
				<path d="M12 145Q72 114 161 198V219H12" fill="#1f393b" />
				<path
					d="M71 218V71A37 37 0 0 1 145 71V174M62 218V71A46 46 0 0 1 154 71V173"
					stroke="#fff3d0"
					strokeWidth="3"
					fill="none"
				/>
			</g>
			<g transform="translate(1340 134)">
				<rect width="238" height="506" rx="112" fill={edge} />
				<rect
					x="10"
					y="10"
					width="218"
					height="484"
					rx="106"
					fill={p("ceiling")}
				/>
				{[156, 284, 412].map((y, i) => (
					<g key={y}>
						<ellipse cx="119" cy={y - 76} rx="122" ry="79" fill={p("warm")} />
						<rect x="9" y={y} width="220" height="13" fill={edge} />
						<rect x="17" y={y + 13} width="205" height="3" fill={glow} />
						{seq(7).map((j) => {
							const h = 35 + rand(i * 17 + j) * 42;
							return (
								<g
									key={j}
									transform={`translate(${36 + j * 13 + (i === 1 ? 88 : 0)} ${y - h})`}
								>
									<rect
										width="12"
										height={h}
										fill={
											["#d5a069", "#264a4d", "#99523d", "#ecd9ab", "#4d4753"][
												j % 5
											]
										}
									/>
									<rect y="8" width="12" height="3" fill="#f0d497" />
								</g>
							);
						})}
						<g transform={`translate(${i === 1 ? 76 : 175} ${y})`}>
							<path
								d="M-18 0Q-38-33-11-47V-62H9V-47Q36-37 18 0Z"
								fill={p("pot")}
							/>
							<path d="M-25-17H24" stroke={oak} strokeWidth="3" />
						</g>
					</g>
				))}
			</g>
			<rect y="691" width="1600" height="315" fill={p("floor")} />
			{seq(6).map((i) => (
				<path
					key={i}
					d={`M0 ${694 + i * 25 + i * i * 6}H1600`}
					stroke="#3f2626"
					opacity=".55"
					strokeWidth="2"
				/>
			))}
			{seq(14).map((i) => (
				<path
					key={i}
					d={`M${80 + i * 114} 692L${-581 + i * 217} 1010`}
					stroke="#371f23"
					opacity=".24"
					strokeWidth="2"
				/>
			))}
			{seq(4).map((i) => (
				<path
					key={i}
					d={`M${284 + 256 * i} 694h226l${-82 + i * 40} 302h-388Z`}
					fill={p("cast")}
				/>
			))}
			<path d="M0 689H1600" stroke={edge} strokeWidth="17" />
			<path d="M0 698H1600" stroke={glow} strokeWidth="3" opacity=".6" />
			<rect
				width="1600"
				height="1000"
				fill={night ? "#10213a" : "#a63c13"}
				opacity={night ? 0.19 : day ? 0 : 0.074}
			/>
			{[300, 402, 1203].map((x, i) => {
				const y = [202, 152, 177][i];
				return (
					<g key={i} transform={`translate(${x} ${y})`}>
						<path d="M0-220V-41" stroke={edge} strokeWidth="4" />
						<rect
							x="-12"
							y="-59"
							width="24"
							height="25"
							rx="4"
							fill={p("steel")}
						/>
						<circle r="108" fill={p("warm")} opacity={day ? 0.32 : 0.92} />
						<circle r="39" fill={day ? "#f8edcf" : "#fff2bf"} />
						<path d="M-52-2C-43-58 43-58 52-2Z" fill="#284644" />
						<path d="M-52-2H52" stroke="#d9a965" strokeWidth="5" />
					</g>
				);
			})}
		</svg>
	);
});
