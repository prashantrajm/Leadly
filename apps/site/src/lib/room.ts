const VERTEX = `
attribute vec2 corner;
varying vec2 screen;
void main() {
	screen = corner * 0.5 + 0.5;
	gl_Position = vec4(corner, 0.0, 1.0);
}`;

// Each film frame is the picture, 1600x900, with its depth map, 480x270,
// under the bottom left corner, so the two can never drift apart.
const FRAGMENT = `
precision highp float;
varying vec2 screen;
uniform sampler2D film;
uniform vec2 crop, look;
uniform float camera;

const vec2 FOCUS = vec2(0.48, 0.5);
const float SPLIT = 270.0 / 1170.0;

float depthAt(vec2 p) {
	vec2 q = clamp(p, 0.005, 0.99);
	return texture2D(film, q * vec2(0.3, SPLIT)).r;
}
vec2 project(vec2 p, float depth) {
	float zoom = 1.035 + camera * (0.03 + 0.17 * depth);
	return FOCUS + (p - FOCUS) / zoom - look * (depth - 0.25) * 0.022;
}

void main() {
	vec2 at = 0.5 + (screen - 0.5) * crop;

	// March from the camera into the room until the ray meets a surface.
	const float STEP = 1.0 / 36.0;
	float depth = 1.0;
	float gap = 1.0;
	vec2 p = project(at, depth);
	for (int i = 0; i < 36; i++) {
		float next = depth - STEP;
		vec2 q = project(at, next);
		float nextGap = next - depthAt(q);
		if (nextGap <= 0.0) {
			p = project(at, mix(depth, next, gap / max(gap - nextGap, 0.0001)));
			break;
		}
		depth = next;
		gap = nextGap;
		p = q;
	}

	p = clamp(p, 0.001, 0.999);
	gl_FragColor = vec4(texture2D(film, vec2(p.x, SPLIT + p.y * (1.0 - SPLIT))).rgb, 1.0);
}`;

const FRAME_RATE = 24;
const PHOTO_RATIO = 16 / 9;

export interface RoomView {
	/** Position in the film, from 0 to 1. */
	time: number;
	camera: number;
	look: [number, number];
}

async function loadFilm(url: string) {
	const response = await fetch(url);
	if (!response.ok) throw new Error(`Film failed to load: ${response.status}`);
	const film = document.createElement("video");
	film.muted = true;
	film.playsInline = true;
	film.preload = "auto";
	const loaded = new Promise((resolve, reject) => {
		film.addEventListener("loadeddata", resolve, { once: true });
		film.addEventListener("error", reject, { once: true });
	});
	// Held in memory so scrubbing never waits on the network.
	film.src = URL.createObjectURL(await response.blob());
	// Safari only decodes frames for a video that has been started once.
	film.play().then(
		() => film.pause(),
		() => {},
	);
	await loaded;
	return film;
}

// Draws the film with real depth, at whatever moment the caller asks for.
// Returns null when WebGL is unavailable.
export async function createRoom(canvas: HTMLCanvasElement, url: string) {
	const gl = canvas.getContext("webgl", { alpha: false, antialias: false });
	if (!gl) return null;

	const program = gl.createProgram();
	for (const [type, source] of [
		[gl.VERTEX_SHADER, VERTEX],
		[gl.FRAGMENT_SHADER, FRAGMENT],
	] as const) {
		const shader = gl.createShader(type);
		if (!shader) return null;
		gl.shaderSource(shader, source);
		gl.compileShader(shader);
		gl.attachShader(program, shader);
	}
	gl.linkProgram(program);
	if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
	gl.useProgram(program);

	gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
	gl.bufferData(
		gl.ARRAY_BUFFER,
		new Float32Array([-1, -1, 3, -1, -1, 3]),
		gl.STATIC_DRAW,
	);
	const corner = gl.getAttribLocation(program, "corner");
	gl.enableVertexAttribArray(corner);
	gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);

	gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
	gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
	for (const [key, value] of [
		[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
		[gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
		[gl.TEXTURE_MIN_FILTER, gl.LINEAR],
		[gl.TEXTURE_MAG_FILTER, gl.LINEAR],
	]) {
		gl.texParameteri(gl.TEXTURE_2D, key, value);
	}
	const crop = gl.getUniformLocation(program, "crop");
	const look = gl.getUniformLocation(program, "look");
	const camera = gl.getUniformLocation(program, "camera");

	const film = await loadFilm(url);
	const frames = Math.floor(film.duration * FRAME_RATE);
	let view: RoomView = { time: 0, camera: 0, look: [0, 0] };
	let frame = -1;
	let seeking = false;

	function paint() {
		const scale = Math.min(window.devicePixelRatio, 1.5);
		const width = Math.round(canvas.clientWidth * scale);
		const height = Math.round(canvas.clientHeight * scale);
		if (canvas.width !== width || canvas.height !== height) {
			canvas.width = width;
			canvas.height = height;
			gl!.viewport(0, 0, width, height);
		}
		const ratio = width / height / PHOTO_RATIO;
		gl!.uniform2f(crop, Math.min(1, ratio), Math.min(1, 1 / ratio));
		gl!.uniform2f(look, ...view.look);
		gl!.uniform1f(camera, view.camera);
		gl!.drawArrays(gl!.TRIANGLES, 0, 3);
	}

	// One seek at a time: while the decoder is busy, only the newest wish counts.
	function seek() {
		const wanted = Math.min(frames - 1, Math.round(view.time * (frames - 1)));
		if (seeking || wanted === frame) return;
		seeking = true;
		frame = wanted;
		film.currentTime = (wanted + 0.5) / FRAME_RATE;
	}

	return new Promise<(next: RoomView) => void>((resolve) => {
		const draw = (next: RoomView) => {
			view = next;
			seek();
			paint();
		};
		film.addEventListener("seeked", () => {
			seeking = false;
			gl.texImage2D(
				gl.TEXTURE_2D,
				0,
				gl.RGB,
				gl.RGB,
				gl.UNSIGNED_BYTE,
				film,
			);
			paint();
			resolve(draw);
			seek();
		});
		seek();
	});
}
