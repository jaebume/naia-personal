import { memo } from "react";
import { studioFrames } from "./studio/StudioProps";
import { Extras, extraObjects, type Extra } from "./studio/Extras";

// Label, width (%), illustrated height in the 320-unit view box, default base (%).
export const objects = {
	peony: ["모란 화병", 16, 304, 72],
	treats: ["꽃다과", 15, 159, 84],
	rabbit: ["달토끼", 12, 303, 80],
	tulips: ["봄꽃 단지", 14, 293, 73],
	finch: ["동박새", 11, 242, 73],
	lotus: ["연꽃등", 13, 208, 81],
	desk: ["문방 책상", 24, 222, 84],
	tea: ["찻상", 18, 182, 85],
	cushion: ["비단 방석", 13, 125, 87],
	chest: ["반닫이", 19, 225, 78],
	rug: ["연화 융단", 52, 106, 85],
	pine: ["소나무 분재", 17, 298, 78],
	jar: ["백자 매화", 13, 297, 77],
	books: ["옛 책", 11, 177, 79],
	lamp: ["청사초롱", 11, 305, 44],
	screen: ["산수 병풍", 28, 268, 73],
	cat: ["낮잠 고양이", 12, 146, 88],
	star: ["혼천의", 16, 290, 78],
	workstation: ["작업 책상", 30, 252, 81],
	swivel: ["회전의자", 13.5, 480, 86],
	files: ["시계 수납장", 14, 400, 74],
	armchair: ["가죽 안락의자", 17, 300, 84],
	...extraObjects,
} as const;
export type Kind = keyof typeof objects;
export const kinds = Object.keys(objects) as Kind[];

function Inlay({ x, y, size = 1 }: { x: number; y: number; size?: number }) {
	return (
		<g transform={`translate(${x} ${y}) scale(${size})`}>
			{[0, 45, 90, 135, 180, 225, 270, 315].map((a) => (
				<path
					key={a}
					d="M0 0Q-13 -12 0 -26Q13 -12 0 0Z"
					transform={`rotate(${a})`}
					fill="none"
					stroke="#edc685"
					strokeWidth="2.4"
				/>
			))}
			<circle r="6" fill="#f5d18c" />
		</g>
	);
}

function Stand({ id }: { id: string }) {
	return (
		<g>
			<path
				d="M52 232V263L45 273H73L78 240H246L251 273H277L271 263V232Z"
				fill="#462326"
			/>
			<path
				d="M39 221H280V244H39Z"
				fill={`url(#${id}oak)`}
				stroke="#492524"
				strokeWidth="3"
			/>
			<path d="M39 221H280V228H39Z" fill={`url(#${id}sheen)`} opacity=".6" />
			<path
				d="M37 224L58 209H258L282 224Z"
				fill="#ca8451"
				stroke="#5e3329"
				strokeWidth="3"
			/>
			<path d="M45 228H276M48 235H272" stroke="#d7a460" strokeWidth="2" />
		</g>
	);
}

export const Furnishing = memo(function Furnishing({
	kind,
	id,
	alternate = false,
}: { kind: Kind; id: string; alternate?: boolean }) {
	if (Object.prototype.hasOwnProperty.call(extraObjects, kind)) {
		return (
			<Extras kind={kind as Extra} id={id + "studio"} active={alternate} />
		);
	}
	const frames = studioFrames(kind);
	if (frames) {
		const height = objects[kind][2];
		return (
			<svg viewBox={`0 0 320 ${height}`} width="100%" aria-hidden="true">
				<g className="nh-art">
					<ellipse
						cx="160"
						cy={height * 0.91}
						rx="129"
						ry={height * 0.055}
						fill="#29121b"
						opacity=".24"
					/>
					<image
						href={(alternate && frames[1]) || frames[0]}
						width="320"
						height={height}
					/>
				</g>
			</svg>
		);
	}
	const paint = (name: string) => `url(#${id}${name})`;
	const figure = () => {
		switch (kind) {
			case "desk":
			case "tea":
				return (
					<>
						<path
							d="M32 208V268H63L63 234H254V268H282V208Z"
							fill="#472627"
							stroke="#351b21"
							strokeWidth="4"
						/>
						<path
							d="M39 224V259H54V225M261 224V259H274V225"
							stroke="#cd925a"
							opacity=".75"
							fill="none"
							strokeWidth="3"
						/>
						<path
							d="M14 189H304V228H14Z"
							fill={paint("oak")}
							stroke="#482429"
							strokeWidth="4"
						/>
						<path
							d="M14 189L51 145H272L304 189Z"
							fill="#bd7950"
							stroke="#572b24"
							strokeWidth="4"
						/>
						<path d="M51 145H272L243 168H79Z" fill={`url(#${id}sheen)`} />
						<path d="M13 196H303M25 220H290" stroke="#e9b573" strokeWidth="3" />
						<path
							d="M48 199V218H272V199M110 199V218M209 199V218"
							stroke="#442328"
							strokeWidth="3"
							fill="none"
						/>
						{[78, 160, 240].map((x) => (
							<circle
								key={x}
								cx={x}
								cy="209"
								r="5"
								fill="#ebbd6d"
								stroke="#48262a"
								strokeWidth="2"
							/>
						))}
						{kind === "desk" ? (
							<>
								<path
									d="M49 119L47 71M57 126L82 57M68 128L89 79M73 126L65 73"
									stroke="#523132"
									strokeWidth="5"
								/>
								<path
									d="M45 74L48 63L50 74M79 61L88 47L85 62M86 83L95 67L92 83"
									stroke="#fbe5c3"
									strokeWidth="4"
								/>
								<path
									d="M41 111H85L79 165H47Z"
									fill={paint("jade")}
									stroke="#456364"
									strokeWidth="3"
								/>
								<ellipse
									cx="54"
									cy="126"
									rx="7"
									ry="18"
									fill={`url(#${id}gloss)`}
								/>
								<path
									d="M99 177L109 142L171 154L232 143L243 179L170 186Z"
									fill="#813d36"
									stroke="#542427"
									strokeWidth="4"
								/>
								<path
									d="M100 172L110 133Q147 131 171 148Q191 130 232 136L241 172Q195 164 170 181Q142 165 100 172"
									fill="#ffeac3"
									stroke="#b48751"
									strokeWidth="2"
								/>
								<path
									d="M171 148V181M115 144L157 151M114 151L157 158M113 157L157 164M184 152L224 144M185 159L224 151M185 165L210 160"
									stroke="#a47a56"
									strokeWidth="3"
									fill="none"
								/>
								<ellipse cx="256" cy="160" rx="18" ry="6" fill="#402a29" />
								<path d="M248 127H264V159H248Z" fill="#ffd591" />
								<circle cx="256" cy="114" r="44" fill={paint("aura")} />
								<path
									d="M256 125Q244 118 258 99Q266 122 256 125"
									fill="#fff1ad"
								/>
							</>
						) : (
							<>
								<path
									d="M145 125Q106 92 108 128Q109 152 148 139"
									stroke="#8ec3aa"
									strokeWidth="9"
									fill="none"
								/>
								<path d="M187 123L230 103L235 110L195 148Z" fill="#5f8981" />
								<path
									d="M132 117Q101 153 147 163H184Q222 147 195 117Z"
									fill={paint("jade")}
									stroke="#436864"
									strokeWidth="3"
								/>
								<ellipse
									cx="139"
									cy="134"
									rx="9"
									ry="16"
									fill={`url(#${id}gloss)`}
								/>
								<ellipse cx="163" cy="115" rx="34" ry="8" fill="#88b2a1" />
								<circle cx="163" cy="106" r="7" fill="#ca975d" />
								{[74, 232].map((x) => (
									<g key={x} transform={`translate(${x} 154)`}>
										<path
											className="nh-steam"
											d="M0 -11 C-27 -33 22 -32 0 -58 S6 -86 3 -97"
											stroke="#fff9e6"
											fill="none"
											strokeWidth="6"
											strokeLinecap="round"
											pointerEvents="none"
										/>
										<path
											d="M-16 0Q-13 26 0 24Q15 25 16 0"
											fill={paint("jade")}
										/>
										<ellipse
											cx="-6"
											cy="9"
											rx="3"
											ry="9"
											fill={`url(#${id}gloss)`}
										/>
										<ellipse
											rx="16"
											ry="5"
											fill="#8f5027"
											stroke="#e6deac"
											strokeWidth="3"
										/>
									</g>
								))}
							</>
						)}
					</>
				);
			case "cushion":
				return (
					<>
						<path
							d="M20 199L94 173L281 192Q306 217 304 247Q270 274 78 267L17 246Z"
							fill="#772c35"
							stroke="#4e2529"
							strokeWidth="4"
						/>
						<path
							d="M20 199Q74 143 244 175L296 208Q224 231 106 230Z"
							fill="#bd4b42"
							stroke="#e2ad68"
							strokeWidth="5"
						/>
						<path
							d="M20 199Q74 143 244 175L220 185Q110 160 48 200Z"
							fill={`url(#${id}sheen)`}
							opacity=".55"
						/>
						<path
							d="M20 225L107 254Q228 261 302 231M106 230V262"
							stroke="#dd9557"
							strokeWidth="3"
							fill="none"
						/>
						<g transform="translate(162 198) scale(1.86 .76)">
							<Inlay x={0} y={0} />
						</g>
					</>
				);
			case "chest":
				return (
					<>
						<path d="M31 253H79V273H31ZM240 253H287V273H240Z" fill="#422424" />
						<path d="M24 104L51 81H274L296 104Z" fill="#c67f49" />
						<path
							d="M24 103H296V258H24Z"
							stroke="#432224"
							fill={paint("oak")}
							strokeWidth="6"
						/>
						<path
							d="M24 103L90 103L50 258L24 258Z"
							fill={`url(#${id}sheen)`}
							opacity=".65"
						/>
						{[116, 182].map((y) => (
							<g key={y} transform={`translate(37 ${y})`}>
								<rect
									width="246"
									height="60"
									fill="#653731"
									stroke="#341e22"
									strokeWidth="4"
								/>
								<rect
									x="6"
									y="6"
									width="234"
									height="48"
									stroke="#bb8156"
									fill="#834338"
									strokeWidth="2"
								/>
								{[44, 199].map((x) => (
									<g key={x}>
										<circle
											cx={x}
											cy="29"
											r="12"
											fill="#482126"
											stroke="#d19d56"
											strokeWidth="5"
										/>
										<circle
											cx={x - 3}
											cy="25"
											r="4"
											fill={`url(#${id}gloss)`}
										/>
										<path
											d={`M${x - 6} 21h12`}
											stroke="#edc487"
											strokeWidth="5"
										/>
									</g>
								))}
							</g>
						))}
						<rect
							x="141"
							y="105"
							width="38"
							height="81"
							rx="10"
							fill="#bb8548"
							stroke="#482423"
							strokeWidth="3"
						/>
						<Inlay x={160} y={128} size={0.64} />
						<path d="M160 151V169" stroke="#402527" strokeWidth="6" />
					</>
				);
			case "rug":
				return (
					<g transform="translate(160 254) scale(1 .205)">
						<ellipse
							rx="154"
							ry="148"
							fill="#32605d"
							stroke="#371e25"
							strokeWidth="4"
						/>
						<ellipse
							cx="-40"
							cy="-45"
							rx="70"
							ry="68"
							fill={`url(#${id}gloss)`}
							opacity=".4"
						/>
						{[146, 141, 119, 115, 63, 52].map((r, i) => (
							<circle
								key={r}
								r={r}
								fill="none"
								stroke={i === 2 ? "#bb7248" : "#dbb575"}
								strokeWidth={i === 2 ? 5 : 2}
							/>
						))}
						{Array.from({ length: 18 }, (_, i) => i * 20).map((angle) => (
							<g key={angle} transform={`rotate(${angle})`}>
								<path
									d="M-11 -122L0 -139L11 -122L0 -128ZM0 -67Q-26 -89 0 -108Q26 -89 0 -67"
									fill="#48766b"
									stroke="#d7ab6e"
									strokeWidth="1.4"
								/>
							</g>
						))}
						<Inlay x={0} y={0} size={1.85} />
					</g>
				);
			case "pine":
				return (
					<>
						<Stand id={id} />
						<path
							d="M143 183Q192 165 158 134Q108 100 165 69Q130 103 179 126Q233 149 176 185M163 133L97 122L59 102L112 113L159 111M169 130L195 98L263 82L204 107L180 140"
							fill="#472e26"
						/>
						<path
							d="M149 179Q198 161 164 132Q133 111 142 91"
							fill="none"
							stroke="#ac794c"
							strokeWidth="5"
						/>
						{[
							[86, 119],
							[58, 112],
							[103, 90],
							[225, 102],
							[270, 94],
							[165, 63],
							[144, 41],
							[192, 56],
							[201, 130],
						].map(([x, y]) => (
							<g key={x} transform={`translate(${x} ${y})`}>
								<ellipse rx="46" ry="18" fill="#233f39" />
								<ellipse cy="-10" rx="36" ry="15" fill="#365e4b" />
								<ellipse cx="-10" cy="-20" rx="25" ry="10" fill="#678257" />
								<path d="M-28 -23L-11 -31L-6 -25L0 -30L11 -25" fill="#a8af68" />
							</g>
						))}
						<ellipse cx="166" cy="181" rx="83" ry="12" fill="#48352b" />
						<path
							d="M76 179Q83 210 114 219H216Q250 212 254 179Z"
							fill={paint("jade")}
							stroke="#4d4a39"
							strokeWidth="4"
						/>
						<path d="M75 183H254M86 197H244" stroke="#eac990" strokeWidth="4" />
					</>
				);
			case "jar":
				return (
					<>
						<path
							d="M146 164L112 68L132 28M105 70L58 47M158 167L209 81L268 54M208 78L206 37M154 165L80 103L26 96"
							fill="none"
							stroke="#563131"
							strokeWidth="7"
						/>
						{[
							[56, 45],
							[83, 63],
							[131, 29],
							[125, 51],
							[88, 110],
							[211, 35],
							[262, 54],
							[223, 76],
							[189, 92],
							[28, 99],
							[199, 56],
						].map(([x, y]) => (
							<use
								key={x}
								href={`#${id}plum`}
								transform={`translate(${x} ${y}) scale(1.43)`}
							/>
						))}
						<path
							d="M109 137H201L191 160C271 211 241 256 193 273H119C78 263 40 200 120 160Z"
							fill={paint("jade")}
							stroke="#4b5253"
							strokeWidth="4"
						/>
						<path
							d="M119 162Q96 205 120 243Q98 198 128 165Z"
							fill={`url(#${id}sheen)`}
							opacity=".8"
						/>
						<path
							d="M109 139H203M117 155H193M112 266H197"
							stroke="#f3d495"
							strokeWidth="6"
						/>
						<Inlay x={155} y={213} size={1.6} />
					</>
				);
			case "books":
				return (
					<>
						{["#305254", "#a44932", "#384668", "#8a6541"].map((color, i) => (
							<g
								key={color}
								transform={`translate(${32 + i * 13} ${237 - i * 34}) skewX(${i % 2 ? 5 : -3})`}
							>
								<rect
									width="218"
									height="37"
									rx="7"
									fill={color}
									stroke="#412629"
									strokeWidth="3"
								/>
								<rect
									width="218"
									height="14"
									rx="7"
									fill={`url(#${id}sheen)`}
									opacity=".7"
								/>
								<path d="M38 7H216V30H38Z" fill="#e9c995" />
								<path
									d="M42 11H208M62 19H210M42 24H176"
									stroke="#a68259"
									strokeWidth="2"
								/>
								<path d="M8 0V33M28 0V33" stroke="#edae60" strokeWidth="5" />
							</g>
						))}
					</>
				);
			case "lamp":
				return (
					<>
						<circle
							cx="160"
							cy="145"
							r="154"
							fill={paint("aura")}
							opacity=".73"
						/>
						<path
							d="M160 1L75 67H245ZM160 217V263"
							stroke="#552c24"
							fill="none"
							strokeWidth="6"
						/>
						<path
							d="M75 66H245L233 208L160 241L87 208Z"
							fill="#9f3836"
							stroke="#492126"
							strokeWidth="7"
						/>
						<path d="M120 73H200L198 204L160 221L122 204Z" fill="#ffcc73" />
						<path
							d="M122 73H150L142 204L122 196Z"
							fill={`url(#${id}sheen)`}
							opacity=".8"
						/>
						<path
							d="M85 76L111 84L115 196L95 183ZM235 76L209 84L205 196L225 183Z"
							fill="#ff8550"
						/>
						<path
							d="M75 66L160 42L245 66L160 90Z"
							fill="#265259"
							stroke="#be8653"
							strokeWidth="5"
						/>
						<path
							d="M79 194L160 222L241 194M69 64H251"
							stroke="#e3af5b"
							strokeWidth="6"
						/>
						<circle cx="160" cy="148" r="28" fill="#fff1ad" />
						<path d="M151 254L140 293H180L169 254Z" fill="#be4634" />
						<circle cx="160" cy="251" r="10" fill="#ffca68" />
					</>
				);
			case "screen":
				return (
					<>
						{[0, 1, 2, 3].map((i) => (
							<g
								key={i}
								transform={`translate(${15 + 73 * i} ${i % 2 === 0 ? 38 : 59}) skewY(${i % 2 === 0 ? 16 : -16})`}
							>
								<rect
									y="0"
									width="73"
									height="215"
									fill="#e3cd9d"
									stroke="#51312a"
									strokeWidth="8"
								/>
								<rect
									y="0"
									width="26"
									height="215"
									fill={`url(#${id}sheen)`}
									opacity=".5"
								/>
								<path
									d="M9 141L24 107L33 118L50 81L63 117V178H9Z"
									fill="#99a492"
								/>
								<path
									d={`M10 ${156 - i * 18}L21 137L44 ${153 + i * 6}L64 126V184H10Z`}
									fill="#43736f"
								/>
								<use
									href={`#${id}pine`}
									transform="translate(37 180) scale(.71)"
									color="#2e534e"
								/>
								{i === 1 && <circle cx="38" cy="52" r="22" fill="#ca6243" />}
								<path
									d="M10 10H63V187H10Z"
									stroke="#af7a49"
									strokeWidth="2"
									fill="none"
								/>
							</g>
						))}
					</>
				);
			case "cat":
				return (
					<>
						<ellipse
							cx="184"
							cy="213"
							rx="111"
							ry="54"
							fill="#c17644"
							stroke="#6d3e33"
							strokeWidth="5"
						/>
						<path
							d="M165 171Q192 217 165 250M202 167Q232 197 219 222M239 174Q254 190 249 207"
							stroke="#9d5031"
							strokeWidth="12"
							fill="none"
						/>
						<g className="nh-cat-tail">
							<path
								d="M268 205Q305 257 178 260Q103 268 92 241"
								stroke="#633729"
								strokeWidth="39"
								fill="none"
								strokeLinecap="round"
							/>
							<path
								d="M268 205Q305 257 178 260Q103 268 92 241"
								stroke="#d79353"
								strokeWidth="31"
								fill="none"
								strokeLinecap="round"
							/>
							<path
								d="M134 255Q100 260 93 241"
								stroke="#ffe4b9"
								strokeWidth="28"
								fill="none"
								strokeLinecap="round"
							/>
						</g>
						<g className="nh-cat-head">
							<path
								d="M34 208L29 147L77 171L108 171L151 148L145 215Q138 260 86 259Q33 258 34 208Z"
								fill="#e5a065"
								stroke="#6a372e"
								strokeWidth="6"
							/>
							<path
								d="M41 164L60 179L44 190M140 162L120 179L137 187"
								fill="#e88a81"
							/>
							<path
								d="M46 230Q70 228 87 197Q100 228 131 231Q121 256 87 256Q56 256 46 230"
								fill="#fff1d2"
							/>
							<path
								className="nh-cat-asleep"
								d="M51 210Q61 222 72 209M103 209Q115 221 123 208"
								fill="none"
								stroke="#442932"
								strokeWidth="5"
								strokeLinecap="round"
							/>
							<g className="nh-cat-awake">
								{[62, 113].map((x) => (
									<g key={x}>
										<ellipse cx={x} cy="207" rx="10" ry="13" fill="#543124" />
										<ellipse cx={x} cy="209" rx="8" ry="10" fill="#81964d" />
										<ellipse cx={x} cy="206" rx="5" ry="10" fill="#301e29" />
										<circle cx={x - 3} cy="201" r="3.5" fill="#fffdeb" />
									</g>
								))}
								<path
									d="M78 234Q87 240 97 234Q87 255 78 234"
									fill="#e78570"
									stroke="#69372e"
									strokeWidth="3"
								/>
							</g>
							<path
								d="M79 224H95L87 230Z"
								fill="#442932"
								stroke="#442932"
								strokeWidth="3"
							/>
							<path
								d="M65 231L11 224M59 239L19 244M113 231L158 223M116 239L158 244"
								stroke="#663c33"
								strokeWidth="3"
							/>
						</g>
					</>
				);
			case "peony":
			case "tulips":
				return (
					<>
						<path
							d="M160 183Q128 98 60 88M160 183L145 62M158 170Q159 98 229 70M154 179L264 128"
							fill="none"
							stroke="#47694a"
							strokeWidth="6"
						/>
						{[
							[153, 162, -43],
							[114, 132, -78],
							[176, 144, 45],
							[125, 102, -36],
							[185, 106, 34],
							[200, 146, 72],
						].map(([x, y, a]) => (
							<g key={x} transform={`translate(${x} ${y}) rotate(${a})`}>
								<path
									d="M0 0Q-41 -22 0 -88Q43 -41 0 0"
									fill="#429b76"
									stroke="#2c6b56"
									strokeWidth="3"
								/>
								<path d="M0 0Q4 -59 0 -88Q-40 -21 0 0" fill="#84c87d" />
							</g>
						))}
						{[
							[56, 102, -32],
							[148, 51, -10],
							[222, 68, 20],
							[257, 118, 40],
							[136, 114, 0],
						].map(([x, y, a], i) => (
							<g key={x} transform={`translate(${x} ${y}) rotate(${a})`}>
								{kind === "peony" ? (
									<>
										{[0, 45, 90, 135, 180, 225, 270, 315].map((angle) => (
											<ellipse
												key={angle}
												cy="-23"
												rx="24"
												ry="26"
												transform={`rotate(${angle})`}
												fill={i % 2 ? "#ffc6cb" : "#f77c93"}
												stroke="#ffc7af"
												strokeWidth="2"
											/>
										))}
										{[25, 97, 169, 241, 313].map((angle) => (
											<ellipse
												key={angle}
												cy="-14"
												rx="17"
												ry="19"
												transform={`rotate(${angle})`}
												fill={i % 2 ? "#f17b98" : "#d34574"}
												stroke="#ffb3ae"
												strokeWidth="2"
											/>
										))}
										<circle r="14" fill="#ffce59" />
										<circle cy="-4" r="7" fill="#fff6a9" />
									</>
								) : (
									<>
										<path
											d="M0 28Q-34 25 -32 -31L-15 -18L0 -40L17 -17L30 -34Q34 19 0 28"
											fill={
												["#f87c80", "#ffce4d", "#d5a7ed", "#ffbe55", "#ff8596"][
													i
												]
											}
											stroke="#fff0c7"
											strokeWidth="3"
										/>
										<path
											d="M0 28Q16 1 30 -34Q34 19 0 28"
											fill="#c83867"
											opacity=".46"
										/>
									</>
								)}
							</g>
						))}
						<path
							d="M102 159H212L199 182Q259 220 192 272H123Q61 218 113 182Z"
							fill={kind === "peony" ? "#3589ab" : "#f19957"}
							stroke="#774844"
							strokeWidth="4"
						/>
						<path
							d="M113 185Q78 215 103 252Q82 208 120 188Z"
							fill={`url(#${id}sheen)`}
							opacity=".7"
						/>
						<path
							d="M103 164H210M111 180H202M118 262H199"
							stroke="#ffda7c"
							strokeWidth="7"
						/>
						<path
							d="M112 208Q94 235 124 255L139 255Q116 224 136 191"
							fill="#fff9d9"
							opacity=".39"
						/>
						<Inlay x={160} y={221} size={1.24} />
					</>
				);
			case "treats":
				return (
					<>
						<ellipse cx="160" cy="241" rx="110" ry="34" fill="#c0804b" />
						<ellipse
							cx="160"
							cy="226"
							rx="146"
							ry="44"
							fill="#6e3035"
							stroke="#ffbf68"
							strokeWidth="4"
						/>
						<ellipse
							cx="160"
							cy="217"
							rx="143"
							ry="39"
							fill="#ae5049"
							stroke="#ffdc97"
							strokeWidth="5"
						/>
						{[
							[94, 196],
							[160, 184],
							[229, 196],
							[62, 224],
							[127, 231],
							[195, 230],
							[265, 221],
						].map(([x, y], i) => (
							<g key={x} transform={`translate(${x} ${y})`}>
								<path
									d="M-30 0Q-35 -57 2 -49Q34 -49 30 0Q0 19 -30 0"
									fill={
										[
											"#fac17d",
											"#e5eb9f",
											"#efaab3",
											"#fdd68a",
											"#e07c80",
											"#99c987",
											"#fff1ef",
										][i]
									}
									stroke="#aa623e"
									strokeWidth="3"
								/>
								<ellipse
									cy="-34"
									rx="23"
									ry="14"
									fill="#fff3cb"
									opacity=".56"
								/>
								<use
									href={`#${id}plum`}
									transform="translate(0 -33) scale(.79 .53)"
								/>
							</g>
						))}
					</>
				);
			case "rabbit":
				return (
					<>
						<ellipse
							cx="238"
							cy="219"
							rx="41"
							ry="36"
							fill="#fff2da"
							stroke="#8d564d"
							strokeWidth="5"
						/>
						<ellipse
							cx="173"
							cy="216"
							rx="83"
							ry="53"
							fill="#fae0c6"
							stroke="#704442"
							strokeWidth="5"
						/>
						<ellipse
							cx="111"
							cy="257"
							rx="41"
							ry="16"
							fill="#fff5e4"
							stroke="#8d564d"
							strokeWidth="4"
						/>
						<ellipse
							cx="207"
							cy="259"
							rx="37"
							ry="16"
							fill="#fff5e4"
							stroke="#8d564d"
							strokeWidth="4"
						/>
						<g className="nh-ears">
							{[114, 173].map((x) => (
								<g
									key={x}
									transform={`translate(${x} 83) rotate(${x === 114 ? -19 : 23})`}
								>
									<ellipse
										rx="30"
										ry="76"
										fill="#fff0dd"
										stroke="#89504a"
										strokeWidth="5"
									/>
									<ellipse rx="15" ry="57" fill="#ffbfc8" />
								</g>
							))}
						</g>
						<ellipse
							cx="144"
							cy="153"
							rx="92"
							ry="70"
							fill="#fff8e6"
							stroke="#834c43"
							strokeWidth="5"
						/>
						{[99, 183].map((x) => (
							<g key={x}>
								<ellipse cx={x} cy="145" rx="10" ry="14" fill="#472a33" />
								<circle cx={x - 2} cy="140" r="4" fill="white" />
								<ellipse cx={x} cy="176" rx="21" ry="10" fill="#f9b4ab" />
							</g>
						))}
						<path
							d="M134 161L143 168L152 161ZM128 176Q133 182 143 168Q151 181 158 176"
							stroke="#894853"
							strokeWidth="5"
							fill="#e47c8b"
						/>
						<path
							d="M144 228Q87 180 91 246Q108 266 144 228Q194 264 195 217Q185 198 144 228"
							fill="#63acc4"
							stroke="#40607b"
							strokeWidth="4"
						/>
						<circle cx="144" cy="229" r="14" fill="#f6ad54" />
					</>
				);
			case "finch":
				return (
					<>
						<path
							d="M104 264H216L164 242L164 199H151V242Z"
							fill="#875341"
							stroke="#4d3039"
							strokeWidth="6"
						/>
						<path
							d="M40 223L280 201"
							stroke="#674037"
							strokeWidth="20"
							strokeLinecap="round"
						/>
						<path
							d="M45 218L275 197"
							stroke="#cb9359"
							strokeWidth="6"
							strokeLinecap="round"
						/>
						<g className="nh-bird">
							<path
								d="M127 173L135 216M164 172L171 209"
								stroke="#6c423e"
								strokeWidth="7"
							/>
							<path
								d="M170 146L292 115L244 156L276 162L182 178Z"
								fill="#648b58"
								stroke="#245a44"
								strokeWidth="4"
							/>
							<path
								d="M69 117Q71 52 132 65Q165 70 176 118L236 145Q211 214 130 197Q67 181 69 117"
								fill="#abbf54"
								stroke="#445c37"
								strokeWidth="5"
							/>
							<path
								d="M76 146Q126 128 155 154L208 180Q105 228 76 146"
								fill="#fff0be"
							/>
							<path
								className="nh-wing"
								d="M135 135Q188 91 238 161Q168 187 135 135"
								fill="#519371"
								stroke="#327056"
								strokeWidth="4"
							/>
							<path d="M73 110L39 124L73 133Z" fill="#884532" />
							<circle
								cx="102"
								cy="104"
								r="18"
								fill="#45242f"
								stroke="#fffdd8"
								strokeWidth="8"
							/>
							<circle cx="97" cy="99" r="5" fill="white" />
						</g>
						<use href={`#${id}plum`} x="253" y="202" />
					</>
				);
			case "lotus":
				return (
					<>
						<ellipse
							cx="160"
							cy="248"
							rx="108"
							ry="25"
							fill="#326964"
							stroke="#c69651"
							strokeWidth="7"
						/>
						<ellipse
							cx="122"
							cy="243"
							rx="18"
							ry="7"
							fill={`url(#${id}gloss)`}
						/>
						<circle cx="160" cy="167" r="155" fill={paint("aura")} />
						{[-64, 64, -37, 37, 0].map((angle) => (
							<path
								key={angle}
								transform={`rotate(${angle} 160 243)`}
								d="M160 243Q76 184 160 87Q244 184 160 243Z"
								fill={angle === 0 ? "#fff4b7" : "#ffadba"}
								stroke="#d76577"
								strokeWidth="4"
							/>
						))}
						<circle cx="160" cy="172" r="45" fill={paint("aura")} />
						{[-58, 58, -22, 22].map((angle) => (
							<path
								key={angle}
								transform={`rotate(${angle} 160 254)`}
								d="M160 254Q98 218 160 165Q220 222 160 254"
								fill="#f37088"
								stroke="#ffd28a"
								strokeWidth="4"
							/>
						))}
						<circle cx="160" cy="223" r="13" fill="#ffe68a" />
					</>
				);
			case "star":
				return (
					<>
						<Stand id={id} />
						<path
							d="M58 120Q62 212 159 212Q249 212 265 107"
							fill="none"
							stroke="#915536"
							strokeWidth="16"
						/>
						<circle
							cx="162"
							cy="112"
							r="92"
							fill="#203c4a"
							stroke="#ae7741"
							strokeWidth="8"
						/>
						<ellipse
							cx="130"
							cy="78"
							rx="30"
							ry="18"
							fill={`url(#${id}gloss)`}
						/>
						{[23, 62, 117, 162].map((a, i) => (
							<ellipse
								key={a}
								transform={`translate(162 112) rotate(${a})`}
								rx={i % 2 === 0 ? 110 : 69}
								ry={i % 2 === 0 ? 36 : 89}
								fill="none"
								stroke={i % 2 ? "#cf994e" : "#f3cf84"}
								strokeWidth={i % 2 ? 4 : 7}
							/>
						))}
						<circle cx="162" cy="112" r="48" fill={paint("aura")} />
						<circle cx="162" cy="112" r="15" fill="#ffe7a3" />
					</>
				);
		}
	};
	const height = objects[kind][2];
	return (
		<svg
			viewBox={`0 ${305 - height} 320 ${height}`}
			width="100%"
			aria-hidden="true"
		>
			<defs>
				{/* A single reusable gloss and ground-shadow blur for every piece's materials. */}
				<linearGradient id={`${id}sheen`} x1="0" y1="0" x2=".85" y2="1">
					<stop offset="0" stopColor="#fff8df" stopOpacity=".62" />
					<stop offset=".4" stopColor="#fff8df" stopOpacity="0" />
				</linearGradient>
				<radialGradient id={`${id}gloss`} cx=".32" cy=".26" r=".75">
					<stop offset="0" stopColor="#fffceb" stopOpacity=".75" />
					<stop offset=".45" stopColor="#fffceb" stopOpacity="0" />
				</radialGradient>
				<filter id={`${id}aoBlur`} x="-60%" y="-60%" width="220%" height="220%">
					<feGaussianBlur stdDeviation="4.5" />
				</filter>
			</defs>
			{kind !== "lamp" && kind !== "rug" && (
				<>
					<ellipse
						cx="160"
						cy="275"
						rx="156"
						ry="21"
						fill="#321520"
						opacity=".18"
						filter={`url(#${id}aoBlur)`}
					/>
					<ellipse
						cx="159"
						cy="272"
						rx="130"
						ry="14"
						fill="#28141a"
						opacity=".33"
						filter={`url(#${id}aoBlur)`}
					/>
				</>
			)}
			<g className="nh-art">{figure()}</g>
		</svg>
	);
});
