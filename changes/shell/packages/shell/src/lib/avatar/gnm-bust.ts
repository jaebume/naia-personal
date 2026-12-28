import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { frameFor, makeFigure } from "./gnm-figure";
import { bustHashes } from "./gnm-model";
import { PearlMotion } from "./gnm-motion";
import { blinkAt, jawTarget } from "./portrait-face";

// Reproduce Blender's robe colour selection without tinting the neck or gold embroidery.
function tintRobe(root: THREE.Group, model: string) {
	if (model !== "PlumBlossom" && model !== "Starfall") return;
	const robe = root.getObjectByName("Robe") as THREE.Mesh;
	const mat = (robe.material as THREE.MeshBasicMaterial).clone();
	const hue = model === "PlumBlossom" ? 0.465 : -0.848;
	mat.customProgramCacheKey = () => model;
	mat.onBeforeCompile = (shader) => {
		shader.fragmentShader = shader.fragmentShader.replace(
			"#include <map_fragment>",
			`
			#include <map_fragment>
			vec3 silk=diffuseColor.rgb;
			float hue=${hue};
			float amount=clamp((silk.b-silk.g)*26.,0.,1.)*step(1.-.205-1.67*abs(vMapUv.x-.519), vMapUv.y);
			vec3 axis=vec3(.577350269);
			vec3 dyed=silk*cos(hue)+cross(axis,silk)*sin(hue)+axis*dot(axis,silk)*(1.-cos(hue));
			diffuseColor.rgb=mix(silk,max(dyed,vec3(0.0)),amount);
		`,
		);
	};
	robe.material = mat;
}

// Only our self-contained GLB. Do not let an arbitrary NVA ask GLTFLoader to fetch URLs.
export async function makeBust(data: ArrayBuffer, expectedId?: string) {
	if (!data.byteLength || data.byteLength > 12 * 1024 * 1024)
		throw Error("model size");
	const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
	const hash = Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join(
		"",
	);
	const model = Object.keys(bustHashes).find((k) => bustHashes[k] === hash);
	if (!model || (expectedId !== undefined && expectedId !== model))
		throw Error("model hash");
	const { scene: root } = await new GLTFLoader().parseAsync(data, "");
	if (model !== "Moonbrush3D") {
		const face = root.getObjectByName("Face") as THREE.Mesh;
		const skin = (face?.material as THREE.MeshBasicMaterial)?.map;
		if (!skin?.image?.width) throw Error("missing portrait texture");
	}
	tintRobe(root, model);
	return new GnmBust(root, model !== "Moonbrush3D", model);
}

const palette = ["happy", "sad", "angry", "surprised", "think"];
export class GnmBust {
	private renderer = new THREE.WebGLRenderer({
		alpha: true,
		antialias: true,
		powerPreference: "low-power",
	});
	private scene = new THREE.Scene();
	private camera = new THREE.OrthographicCamera(-2, 2, 2, -2, 0.1, 20);
	private meshes: THREE.Mesh[] = [];
	private weights: Record<string, number> = {};
	private head: THREE.Object3D;
	private last = -1000;
	private blink = performance.now() + 1940;
	private jaw = 0;
	private ended = false;
	private angle = 0;
	private currentMood = "neutral";
	private secondary?: PearlMotion;
	private body?: THREE.Object3D;
	private figure?: ReturnType<typeof makeFigure>;
	private full = false;
	get yaw() {
		return this.angle;
	}
	set yaw(value: number) {
		this.angle = THREE.MathUtils.clamp(
			value,
			this.secondary ? -0.265 : -1.3,
			this.secondary ? 0.265 : 1.3,
		);
	}
	metrics() {
		return {
			jaw: this.jaw,
			mood: this.currentMood,
			blink: this.weights.blink ?? 0,
			hair: this.secondary?.hair ?? 0,
			fullBody: this.full,
		};
	}
	constructor(
		private root: THREE.Group,
		pearl = false,
		private readonly model?: string,
	) {
		const head = root.getObjectByName("Head");
		if (!head) throw new Error("Missing head");
		this.head = head;
		if (pearl) {
			this.secondary = new PearlMotion(root);
			this.body = root.getObjectByName("BodyRoot");
		}
		root.traverse((obj) => {
			if (obj instanceof THREE.Mesh) this.meshes.push(obj);
		});
		const key = new THREE.DirectionalLight(0xfff0e6, 1.68);
		key.position.set(-3, 5, 5);
		const rim = new THREE.DirectionalLight(0xffd6ff, 2.2);
		rim.position.set(3, 3, -4);
		this.scene.add(
			root,
			new THREE.HemisphereLight(0xfff7ff, 0xffdbe8, 2.02),
			key,
			rim,
		);
		this.camera.position.z = 7;
	}
	draw(
		c: CanvasRenderingContext2D,
		t: number,
		mood: string,
		speaking: boolean,
		level: number | null,
		small = false,
		reduced = false,
	) {
		if (this.ended || this.renderer.getContext().isContextLost())
			throw Error("WebGL context");
		const w = c.canvas.width;
		const h = c.canvas.height;
		if (!w || !h) return;
		const d = Math.min(1, 900 / Math.max(w, h));
		const rw = Math.round(w * d);
		const rh = Math.round(h * d);
		const canvas = this.renderer.domElement;
		const full = !small && !!this.model;
		const changed = this.full !== full;
		if (changed) {
			if (full && this.model && !this.figure) {
				this.secondary?.resetStrands();
				this.figure = makeFigure(this.root, this.model);
				this.secondary?.fitFigure(this.root);
			}
			this.figure?.show(full);
			this.full = full;
		}
		if (canvas.width !== rw || canvas.height !== rh)
			this.renderer.setSize(rw, rh, false);
		else if (!changed && t - this.last < 1000 / (speaking ? 30 : 24) - 1)
			return;
		const dt = Math.max(1, Math.min(140, t - this.last));
		this.last = t;
		const pearl = !!this.secondary;
		this.currentMood = mood;
		const frame = full && this.model ? frameFor(this.model, w / h) : null;
		const span = frame
			? frame.span
			: pearl
				? Math.max(small ? 3.21 : 5.67, ((small ? 3.18 : 5.42) * h) / w)
				: Math.max(small ? 2.76 : 4.52, ((small ? 2.5 : 3.58) * h) / w);
		const cam = this.camera;
		cam.right = (span * 0.5 * w) / h;
		cam.left = -cam.right;
		cam.top = span * 0.5;
		cam.bottom = -cam.top;
		cam.position.y = frame
			? frame.center
			: pearl
				? small
					? 0.025
					: span / 2 - 3.12
				: small
					? 0.08
					: -0.42;
		cam.updateProjectionMatrix();
		const s = t * 0.001;
		if (t - this.blink > 208) this.blink = t + 2550 + Math.random() * 2950;
		const blink = reduced ? 0 : blinkAt(t - this.blink);
		const a = this.weights;
		for (const key of palette)
			a[key] = THREE.MathUtils.lerp(
				a[key] || 0,
				mood === key ? 1 : 0,
				1 - Math.exp(-dt / 130),
			);
		const target = jawTarget(speaking, level, t);
		this.jaw = THREE.MathUtils.lerp(
			this.jaw,
			target,
			1 - Math.exp(-dt / (target > this.jaw ? 26 : 52)),
		);
		const round = 0.34 + 0.33 * Math.sin(14 * s);
		a.aa = this.jaw * (1 - round);
		a.ou = this.jaw * round;
		a.blink = blink;
		const gaze = reduced
			? 0
			: 0.32 * Math.tanh(3 * Math.sin(1.06 * s)) + 0.15 * Math.sin(2 * s);
		a.lookLeft = Math.max(-gaze, 0);
		a.lookRight = Math.max(gaze, 0);
		a.lookUp = a.think * 0.77;
		for (const m of this.meshes) {
			if (!m.morphTargetDictionary || !m.morphTargetInfluences) continue;
			for (const [key, i] of Object.entries(m.morphTargetDictionary)) {
				let w = a[key] || 0;
				if (m.name.startsWith("Expression") && key !== "blink") w *= 1 - blink;
				if (key === "surprised" && speaking)
					w *= pearl ? 0.18 : m.name.startsWith("Lips") ? 0 : 0.65;
				if (
					pearl &&
					key === "happy" &&
					speaking &&
					!m.name.startsWith("Expression")
				)
					w *= 0.45 + 0.35 * this.jaw;
				m.morphTargetInfluences[i] = w;
			}
		}
		this.root.rotation.y = this.yaw;
		if (this.body) this.body.rotation.y = -0.81 * this.yaw;
		this.head.rotation.set(
			reduced
				? 0
				: 0.023 * Math.sin(s * 1.7) +
						0.04 * this.jaw -
						0.075 * a.think +
						0.055 * a.sad,
			reduced ? 0 : 0.106 * Math.sin(s * 0.78) + 0.055 * gaze,
			reduced
				? 0
				: 0.023 * Math.sin(s * 0.88) + 0.095 * a.think - 0.052 * a.happy,
		);
		this.root.position.y = reduced || full ? 0 : 0.019 * Math.sin(s * 1.62);
		if (full && this.figure) {
			this.figure.pose(s, this.jaw, reduced);
			this.head.rotation.y += this.figure.gaze;
			this.head.rotation.z += this.figure.tilt;
		}
		if (this.secondary) {
			const angle = this.head.rotation;
			angle.x *= 0.39;
			angle.y = THREE.MathUtils.clamp(
				0.57 * angle.y + 0.04 * this.jaw * Math.sin(s * 3.1),
				-0.29 - this.yaw,
				0.29 - this.yaw,
			);
			angle.z =
				0.54 * angle.z + (reduced ? 0 : 0.031 * this.jaw * Math.sin(s * 3.8));
			this.secondary.step(t, this.yaw + angle.y + 1.55 * angle.z, reduced);
		}
		this.renderer.render(this.scene, cam);
		c.clearRect(0, 0, w, h);
		c.drawImage(canvas, 0, 0, w, h);
	}
	dispose() {
		if (this.ended) return;
		this.ended = true;
		const materials = new Set<THREE.Material>();
		const textures = new Set<THREE.Texture>();
		this.root.traverse((m) => {
			if (!(m instanceof THREE.Mesh)) return;
			m.geometry.dispose();
			for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
				if (mat.map) textures.add(mat.map);
				materials.add(mat);
			}
		});
		for (const texture of textures) texture.dispose();
		for (const material of materials) material.dispose();
		this.renderer.dispose();
		this.renderer.forceContextLoss();
	}
}
