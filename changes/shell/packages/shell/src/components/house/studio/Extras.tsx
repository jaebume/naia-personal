// Locally drawn furnishings. Keep this component deterministic for the phone's SVG build.
export const extraObjects = {
	planter: ["몬스테라", 12, 445, 76],
	arcLamp: ["플로어 조명", 12, 560, 75],
	espresso: ["커피 바", 17, 335, 86],
	board: ["아이디어 보드", 17, 349, 74],
	aquarium: ["열대어 수조", 16, 255, 76],
	player: ["레코드장", 16, 240, 82],
	carpet: ["모던 러그", 54, 101, 90],
} as const;
export type Extra = keyof typeof extraObjects;
const list = (n: number) => Array.from({ length: n }, (_, i) => i);
export function Extras({
	kind,
	active = false,
	id,
}: { kind: Extra; active?: boolean; id: string }) {
	const h = extraObjects[kind][2],
		dark = "#342938",
		brass = "#dda05f";
	const g = (k: string) => "url(#" + id + k + ")";
	const cabinet = (
		<g>
			<path d="M36 183v45h14l10-45m204 0 9 45h12v-45" fill={dark} />
			<rect x="20" y="112" width="280" height="92" rx="6" fill={g("walnut")} />
			<rect x="29" y="123" width="263" height="69" rx="6" fill="#35272c" />
			<path d="M18 114h284" stroke="#ffc786" strokeWidth="6" />
			<g fill="#a05c39">
				{list(12).map((i) => (
					<rect key={i} x={36 + i * 8} y="126" width="5" height="64" rx="2" />
				))}
			</g>
			{list(8).map((i) => (
				<rect
					key={i}
					x={147 + i * 12}
					y={130 + (i % 3) * 3}
					width="10"
					height={59 - (i % 3) * 3}
					fill={["#3a6d67", "#d9b77e", "#a84e32", "#566d87"][i % 4]}
				/>
			))}
			<path d="M255 139l17 49" stroke="#e8d7aa" strokeWidth="13" />
		</g>
	);
	function art() {
		switch (kind) {
			case "planter":
				return (
					<>
						{[
							[-89, 166, -62],
							[66, 171, 50],
							[-47, 108, -31],
							[33, 79, 27],
							[5, 155, 4],
							[-80, 246, -69],
							[75, 241, 67],
						].map(([dx, y, a], i) => (
							<g key={i}>
								<path
									d={`M159 336 Q${160 + dx * 0.1} ${y + 53} ${160 + dx} ${y}`}
									stroke="#345139"
									strokeWidth="7"
									fill="none"
								/>
								<g
									transform={`translate(${160 + dx} ${y}) rotate(${a + (active ? 8 : 0)}) scale(${i === 3 ? 0.86 : 0.93})`}
								>
									<path
										d="M0 50C-28 78-70 17-53-16L-15 10-47-28Q-44-57-19-63L-6-24-8-69L6-89L17-47L24-65Q45-53 49-28L14 4L51-15Q76 36 0 50"
										fill={i % 2 ? "#337b5a" : "#214d46"}
									/>
									<path
										d="M0 50Q12-32 6-89L17-47L24-65Q45-53 49-28L14 4L51-15Q76 36 0 50"
										fill={i % 2 ? "#82a64f" : "#4f9165"}
									/>
									<path d="M0 56L5-70" stroke="#bbce74" strokeWidth="3" />
								</g>
							</g>
						))}
						<path d="M75 293h170l-24 129H99Z" fill={g("ivory")} />
						<rect
							x="70"
							y="286"
							width="180"
							height="24"
							rx="10"
							fill={g("ivory")}
						/>
						<path d="M91 380h138l-8 42H99Z" fill={g("copper")} />
						{active && (
							<path d="M242 218q-35 47 0 49q36-3 0-49" fill="#94e1e7" />
						)}
					</>
				);
			case "arcLamp":
				return (
					<>
						<ellipse cx="132" cy="527" rx="103" ry="20" fill={dark} />
						<path
							d="M130 526L75 500V118Q75 26 197 64V112"
							fill="none"
							stroke={dark}
							strokeWidth="16"
						/>
						<path
							d="M130 520L79 498V117Q79 29 194 66V112"
							fill="none"
							stroke={brass}
							strokeWidth="5"
						/>
						{!active && (
							<ellipse cx="198" cy="204" rx="122" ry="176" fill={g("light")} />
						)}
						<circle
							cx="198"
							cy="184"
							r="37"
							fill={active ? "#c8b7a3" : "#fffbd0"}
						/>
						<path d="M110 189q17-105 87-105q66 0 90 105Z" fill={g("green")} />
						<path d="M109 189h179" stroke={brass} strokeWidth="9" />
					</>
				);
			case "espresso":
				return (
					<g transform="translate(0 93)">
						{cabinet}
						<rect x="45" y="-39" width="157" height="147" rx="14" fill={dark} />
						<rect
							x="54"
							y="-18"
							width="137"
							height="107"
							rx="7"
							fill="#62504a"
						/>
						<rect
							x="39"
							y="-48"
							width="171"
							height="61"
							rx="11"
							fill={g("green")}
						/>
						<circle cx="123" cy="-19" r="23" fill={brass} />
						<circle cx="123" cy="-19" r="17" fill="#fff0c9" />
						<path
							d="M123-19l9-11M93 23h58l47 14"
							stroke={dark}
							strokeWidth="10"
							fill="none"
						/>
						<circle
							cx="66"
							cy="-17"
							r="7"
							fill={active ? "#f7d46a" : "#9be3af"}
						/>
						<circle cx="181" cy="-17" r="7" fill={brass} />
						{active && <path d="M123 27v40" stroke="#e59648" strokeWidth="7" />}
						<circle
							cx="147"
							cy="70"
							r="14"
							fill="none"
							stroke="#efe0ce"
							strokeWidth="7"
						/>
						<path d="M95 55H148Q152 93 122 93Q93 93 95 55" fill={g("ivory")} />
						<rect
							x="217"
							y="37"
							width="62"
							height="73"
							rx="9"
							fill={g("copper")}
						/>
						<rect x="221" y="25" width="54" height="18" rx="5" fill={dark} />
						<ellipse cx="247" cy="72" rx="13" ry="17" fill={dark} />
					</g>
				);
			case "board":
				return (
					<>
						<path
							d="M51 333L86 126M267 333L231 126M160 317V100"
							stroke={dark}
							strokeWidth="17"
							fill="none"
						/>
						<rect
							x="7"
							y="26"
							width="306"
							height="225"
							rx="10"
							fill={g("walnut")}
						/>
						<rect x="18" y="37" width="284" height="203" fill="#fcf0d7" />
						{[0, 1, 2].map((i) => (
							<g key={i} transform={`translate(${31 + 91 * i} 54)`}>
								<rect
									width="66"
									height="8"
									rx="4"
									fill={["#a14e38", "#397c6d", "#775fa2"][i]}
								/>
								{list([2, 1, 2][i]).map((j) => (
									<g
										key={j}
										transform={`translate(${active && i === 1 ? 90 : 0} ${25 + j * 73}) rotate(${i - j * 5})`}
									>
										<path
											d="M0 0H67V57L57 64H0Z"
											fill={["#f7c757", "#90cfb2", "#fab398"][(i + j) % 3]}
										/>
										<path
											d="M10 19h42M10 32h28"
											stroke="#92614c"
											opacity=".65"
											strokeWidth="4"
										/>
									</g>
								))}
							</g>
						))}
						{active && (
							<path
								d="M127 126l18 19 36-47"
								stroke="#26765e"
								strokeWidth="11"
								fill="none"
							/>
						)}
					</>
				);
			case "aquarium":
				return (
					<>
						<rect
							x="14"
							y="24"
							width="292"
							height="201"
							rx="22"
							fill={g("ocean")}
						/>
						<rect x="11" y="17" width="298" height="23" rx="9" fill={dark} />
						{list(10).map((i) => (
							<path
								key={i}
								transform={`translate(${38 + i * 26} 217) scale(1 ${0.34 + 0.24 * (i % 4)})`}
								d="M0 0Q-28-69 0-99Q-7-54 12-13"
								fill={i % 2 ? "#59bd77" : "#2b9275"}
							/>
						))}
						{[0, 1, 2].map((i) => (
							<g
								key={i}
								transform={`translate(${[76, 191, 143][i] + (active ? 34 : 0)} ${[101, 74, 145][i]}) scale(${i === 1 ? -0.7 : 1} .85)`}
							>
								<path
									d="M-44-19L-17-6Q17-37 38 0Q18 32-17 6L-44 23Z"
									fill={i === 2 ? "#ffdc66" : "#ff8c52"}
								/>
								<path
									d="M0-14Q8-4 0 14"
									stroke="white"
									strokeWidth="7"
									fill="none"
								/>
								<circle cx="25" cy="-4" r="4" fill={dark} />
							</g>
						))}
						{list(7).map((i) => (
							<circle
								key={i}
								cx={269 - 11 * (i % 2)}
								cy={49 + i * 18}
								r={(i % 3) + 4}
								fill="none"
								stroke="#e9feff"
								opacity=".7"
								strokeWidth="2"
							/>
						))}
						<rect
							x="9"
							y="211"
							width="302"
							height="31"
							rx="8"
							fill={g("walnut")}
						/>
					</>
				);
			case "player":
				return (
					<>
						{cabinet}
						<rect x="42" y="58" width="140" height="51" rx="5" fill={dark} />
						<ellipse
							cx="110"
							cy="58"
							rx="65"
							ry="17"
							fill="#171424"
							stroke="#917e7c"
							strokeWidth="6"
						/>
						<ellipse
							cx="110"
							cy="58"
							rx="21"
							ry="7"
							fill={active ? "#79dabb" : "#fca258"}
						/>
						<path
							d={active ? "M171 49L132 72" : "M174 45L167 81"}
							stroke="#f6dbae"
							strokeWidth="6"
						/>
						<rect x="208" y="7" width="68" height="103" rx="4" fill="#272531" />
						<circle
							cx="242"
							cy="71"
							r="25"
							stroke={brass}
							strokeWidth="4"
							fill="#383744"
						/>
						<circle cx="242" cy="28" r="10" fill="#d2924d" />
					</>
				);
			case "carpet":
				return (
					<>
						<ellipse
							cx="160"
							cy="52"
							rx="159"
							ry="47"
							fill="#37232a"
							opacity=".44"
						/>
						<ellipse
							cx="160"
							cy="48"
							rx="158"
							ry="46"
							fill="#31605e"
							stroke="#b67742"
							strokeWidth="1"
						/>
						{[0, 1, 2].map((i) => (
							<ellipse
								key={i}
								cx="160"
								cy="48"
								rx={151 - 7 * i}
								ry={42 - 3 * i}
								fill="none"
								stroke="#e4bb7b"
								opacity=".85"
								strokeWidth={i === 1 ? 1.5 : 0.6}
							/>
						))}
						<g stroke="#e7bd82" fill="none" opacity=".53" strokeWidth=".65">
							{list(15).map((i) => (
								<ellipse
									key={i}
									cx={111 + i * 7}
									cy="48"
									rx={56 + i * 0.7}
									ry="28"
								/>
							))}
						</g>
					</>
				);
		}
	}
	return (
		<svg viewBox={`0 0 320 ${h}`} width="100%" aria-hidden="true">
			<defs>
				{[
					["walnut", "#673628", "#c17e4e", "#713c2c"],
					["green", "#173d3b", "#528476", "#264847"],
					["copper", "#875536", "#f5c47a", "#985938"],
					["ivory", "#ad826c", "#fff3cd", "#c6a792"],
					["ocean", "#60cbd1", "#197b99", "#182f57"],
				].map(([name, a, b, c]) => (
					<linearGradient
						key={name}
						id={id + name}
						x2={name === "ocean" ? 0 : 1}
						y2={name === "ocean" ? 1 : 0}
					>
						<stop stopColor={a} />
						<stop offset=".5" stopColor={b} />
						<stop offset="1" stopColor={c} />
					</linearGradient>
				))}
				<radialGradient id={id + "light"}>
					<stop stopColor="#ffde70" stopOpacity=".8" />
					<stop offset="1" stopColor="#ffde70" stopOpacity="0" />
				</radialGradient>
			</defs>
			{kind !== "carpet" && (
				<ellipse
					cx="157"
					cy={h * 0.94}
					rx="136"
					ry={h * 0.05}
					fill="#2a141b"
					opacity=".27"
				/>
			)}
			<g className="nh-art">{art()}</g>
		</svg>
	);
}
