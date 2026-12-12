export const MM_PER_MIL = 0.0254;
export const MILS_PER_INCH = 1000;

export type DisplayUnit = 'mm' | 'mil' | 'inch';
export type ImageKind = 'object' | 'image';
export type MeasureBasis = 'distance' | 'dx' | 'dy';
export type ScaleMode = 'uniform' | 'widthOnly' | 'heightOnly';
export type AnchorMode = 'point1' | 'center' | 'topLeft';

export interface Point2D {
	x: number;
	y: number;
}

export interface ImageGeometry {
	id: string;
	kind: ImageKind;
	x: number;
	y: number;
	width: number;
	height: number;
	rotation: number;
	mirror: boolean;
	layer: number;
	locked: boolean;
	label: string;
	displayName?: string;
	layerName?: string;
	canvasX?: number;
	canvasY?: number;
	index?: number;
}

export interface CalibrationInput {
	image: ImageGeometry;
	p1: Point2D;
	p2: Point2D;
	targetValue: number;
	unit: DisplayUnit;
	measureBasis: MeasureBasis;
	scaleMode: ScaleMode;
	anchorMode: AnchorMode;
	rotationCcw?: boolean;
}

export interface CalibrationResult {
	measuredMil: number;
	targetMil: number;
	scaleX: number;
	scaleY: number;
	newX: number;
	newY: number;
	newWidth: number;
	newHeight: number;
	newP1: Point2D;
	newP2: Point2D;
	warning?: string;
}

export interface IndicatorMarkerShape {
	type: 'point' | 'line' | 'circle' | 'rectangle' | 'arc';
	x?: number;
	y?: number;
	r?: number;
	startX?: number;
	startY?: number;
	endX?: number;
	endY?: number;
}

export function roundMil(value: number): number {
	return Math.round(value * 1e4) / 1e4;
}

export function toMil(value: number, unit: DisplayUnit): number {
	if (!Number.isFinite(value)) {
		return Number.NaN;
	}
	switch (unit) {
		case 'mm':
			return value / MM_PER_MIL;
		case 'inch':
			return value * MILS_PER_INCH;
		case 'mil':
			return value;
	}
}

export function fromMil(mil: number, unit: DisplayUnit): number {
	if (!Number.isFinite(mil)) {
		return Number.NaN;
	}
	switch (unit) {
		case 'mm':
			return mil * MM_PER_MIL;
		case 'inch':
			return mil / MILS_PER_INCH;
		case 'mil':
			return mil;
	}
}

export function formatLength(mil: number, unit: DisplayUnit, decimals?: number): string {
	const converted = fromMil(mil, unit);
	const digits = decimals ?? (unit === 'mm' ? 3 : unit === 'inch' ? 4 : 1);
	return converted.toFixed(digits);
}

export function measureSpanMil(p1: Point2D, p2: Point2D, basis: MeasureBasis): number {
	const dx = p2.x - p1.x;
	const dy = p2.y - p1.y;
	switch (basis) {
		case 'distance':
			return Math.hypot(dx, dy);
		case 'dx':
			return Math.abs(dx);
		case 'dy':
			return Math.abs(dy);
	}
}

/**
 * Rotate a 2D vector in EasyEDA PCB coordinate system (+X right, +Y up).
 */
export function rotateVec(dx: number, dy: number, deg: number, ccw = true): Point2D {
	const rad = ((ccw ? deg : -deg) * Math.PI) / 180;
	const c = Math.cos(rad);
	const s = Math.sin(rad);
	return {
		x: dx * c - dy * s,
		y: dx * s + dy * c,
	};
}

function normalizeDeg(deg: number): number {
	const r = ((deg % 360) + 360) % 360;
	return Math.abs(r - 360) < 1e-6 ? 0 : r;
}

function isMultipleOf90(deg: number): number | null {
	const norm = normalizeDeg(deg);
	for (const k of [0, 90, 180, 270]) {
		if (Math.abs(norm - k) < 1e-4) {
			return k;
		}
	}
	return null;
}

export function calculateCalibration(input: CalibrationInput): CalibrationResult {
	const {
		image,
		p1,
		p2,
		targetValue,
		unit,
		measureBasis,
		scaleMode,
		anchorMode,
		rotationCcw = true,
	} = input;

	if (!Number.isFinite(image.width) || !Number.isFinite(image.height) || image.width <= 0 || image.height <= 0) {
		throw new Error('目标图片的当前宽高无效（必须大于 0）');
	}
	if (!Number.isFinite(p1.x) || !Number.isFinite(p1.y) || !Number.isFinite(p2.x) || !Number.isFinite(p2.y)) {
		throw new TypeError('参考点坐标无效');
	}

	const measuredMil = measureSpanMil(p1, p2, measureBasis);
	if (!Number.isFinite(measuredMil) || measuredMil < 0.01) {
		if (measureBasis === 'dx') {
			throw new Error('两点的水平距离 ΔX 太小或为 0，请重新取点或切换测量基准');
		}
		if (measureBasis === 'dy') {
			throw new Error('两点的垂直距离 ΔY 太小或为 0，请重新取点或切换测量基准');
		}
		throw new Error('两点间距太小或重合，请在图片上拾取两个不同的点');
	}

	const targetMil = toMil(targetValue, unit);
	if (!Number.isFinite(targetMil) || targetMil <= 0) {
		throw new Error('请输入大于 0 的实际物理距离');
	}

	const ratio = targetMil / measuredMil;
	if (!Number.isFinite(ratio) || ratio < 0.001 || ratio > 1000) {
		throw new Error('计算出的缩放比例超出安全范围（0.001x ~ 1000x），请检查单位或输入数值');
	}

	const rot90 = isMultipleOf90(image.rotation);
	let scaleW = 1;
	let scaleH = 1;
	let canvasScaleX: number | null = null;
	let canvasScaleY: number | null = null;
	let warning: string | undefined;

	if (scaleMode === 'uniform') {
		scaleW = ratio;
		scaleH = ratio;
		canvasScaleX = ratio;
		canvasScaleY = ratio;
	}
	else if (rot90 === 0 || rot90 === 180) {
		if (scaleMode === 'widthOnly') {
			scaleW = ratio;
			scaleH = 1;
			canvasScaleX = ratio;
			canvasScaleY = 1;
		}
		else {
			scaleW = 1;
			scaleH = ratio;
			canvasScaleX = 1;
			canvasScaleY = ratio;
		}
	}
	else if (rot90 === 90 || rot90 === 270) {
		// When rotated 90/270 deg, image local width aligns with canvas Y and height aligns with canvas X.
		if (scaleMode === 'widthOnly') {
			scaleW = 1;
			scaleH = ratio;
			canvasScaleX = ratio;
			canvasScaleY = 1;
		}
		else {
			scaleW = ratio;
			scaleH = 1;
			canvasScaleX = 1;
			canvasScaleY = ratio;
		}
	}
	else {
		if (scaleMode === 'widthOnly') {
			scaleW = ratio;
			scaleH = 1;
		}
		else {
			scaleW = 1;
			scaleH = ratio;
		}
		warning = '图片当前存在非 90° 倍数的旋转角度，单轴拉伸已沿图片自身局部轴应用';
	}

	const newWidth = image.width * scaleW;
	const newHeight = image.height * scaleH;
	if (!Number.isFinite(newWidth) || !Number.isFinite(newHeight) || newWidth > 2_000_000 || newHeight > 2_000_000) {
		throw new Error('缩放后的图片尺寸过大，超出安全上限');
	}

	let newX = image.x;
	let newY = image.y;
	let newP1: Point2D = { ...p1 };
	let newP2: Point2D = { ...p2 };

	if (anchorMode === 'topLeft') {
		newX = image.x;
		newY = image.y;
		if (canvasScaleX !== null && canvasScaleY !== null) {
			newP1 = {
				x: image.x + canvasScaleX * (p1.x - image.x),
				y: image.y + canvasScaleY * (p1.y - image.y),
			};
			newP2 = {
				x: image.x + canvasScaleX * (p2.x - image.x),
				y: image.y + canvasScaleY * (p2.y - image.y),
			};
		}
		else {
			const l1 = rotateVec(p1.x - image.x, p1.y - image.y, -image.rotation, rotationCcw);
			const l2 = rotateVec(p2.x - image.x, p2.y - image.y, -image.rotation, rotationCcw);
			const s1 = rotateVec(l1.x * scaleW, l1.y * scaleH, image.rotation, rotationCcw);
			const s2 = rotateVec(l2.x * scaleW, l2.y * scaleH, image.rotation, rotationCcw);
			newP1 = { x: image.x + s1.x, y: image.y + s1.y };
			newP2 = { x: image.x + s2.x, y: image.y + s2.y };
		}
	}
	else if (anchorMode === 'point1') {
		if (canvasScaleX !== null && canvasScaleY !== null) {
			newX = p1.x + canvasScaleX * (image.x - p1.x);
			newY = p1.y + canvasScaleY * (image.y - p1.y);
			newP1 = { ...p1 };
			newP2 = {
				x: p1.x + canvasScaleX * (p2.x - p1.x),
				y: p1.y + canvasScaleY * (p2.y - p1.y),
			};
		}
		else {
			// Non-uniform stretch with arbitrary rotation: keep top-left fixed to avoid shear mismatch.
			newX = image.x;
			newY = image.y;
			const l1 = rotateVec(p1.x - image.x, p1.y - image.y, -image.rotation, rotationCcw);
			const l2 = rotateVec(p2.x - image.x, p2.y - image.y, -image.rotation, rotationCcw);
			const s1 = rotateVec(l1.x * scaleW, l1.y * scaleH, image.rotation, rotationCcw);
			const s2 = rotateVec(l2.x * scaleW, l2.y * scaleH, image.rotation, rotationCcw);
			newP1 = { x: image.x + s1.x, y: image.y + s1.y };
			newP2 = { x: image.x + s2.x, y: image.y + s2.y };
		}
	}
	else {
		// anchorMode === 'center'
		// In EasyEDA PCB (+X right, +Y up), center relative to top-left is (+width/2, -height/2) before rotation.
		const oldCenterOffset = rotateVec(image.width / 2, -image.height / 2, image.rotation, rotationCcw);
		const newCenterOffset = rotateVec(newWidth / 2, -newHeight / 2, image.rotation, rotationCcw);
		const centerX = image.x + oldCenterOffset.x;
		const centerY = image.y + oldCenterOffset.y;
		newX = centerX - newCenterOffset.x;
		newY = centerY - newCenterOffset.y;

		if (canvasScaleX !== null && canvasScaleY !== null) {
			newP1 = {
				x: centerX + canvasScaleX * (p1.x - centerX),
				y: centerY + canvasScaleY * (p1.y - centerY),
			};
			newP2 = {
				x: centerX + canvasScaleX * (p2.x - centerX),
				y: centerY + canvasScaleY * (p2.y - centerY),
			};
		}
		else {
			const l1 = rotateVec(p1.x - centerX, p1.y - centerY, -image.rotation, rotationCcw);
			const l2 = rotateVec(p2.x - centerX, p2.y - centerY, -image.rotation, rotationCcw);
			const s1 = rotateVec(l1.x * scaleW, l1.y * scaleH, image.rotation, rotationCcw);
			const s2 = rotateVec(l2.x * scaleW, l2.y * scaleH, image.rotation, rotationCcw);
			newP1 = { x: centerX + s1.x, y: centerY + s1.y };
			newP2 = { x: centerX + s2.x, y: centerY + s2.y };
		}
	}

	return {
		measuredMil,
		targetMil,
		scaleX: scaleW,
		scaleY: scaleH,
		newX: roundMil(newX),
		newY: roundMil(newY),
		newWidth: roundMil(newWidth),
		newHeight: roundMil(newHeight),
		newP1: { x: roundMil(newP1.x), y: roundMil(newP1.y) },
		newP2: { x: roundMil(newP2.x), y: roundMil(newP2.y) },
		warning,
	};
}

export function buildCalibrationMarkers(
	p1: Point2D | null,
	p2: Point2D | null,
	image?: Pick<ImageGeometry, 'width' | 'height'> | null,
): Array<IndicatorMarkerShape> {
	const markers: Array<IndicatorMarkerShape> = [];
	const span = p1 && p2
		? Math.hypot(p2.x - p1.x, p2.y - p1.y)
		: image
			? Math.max(image.width, image.height) * 0.25
			: 1000;
	const arm = Math.max(15, Math.min(160, span * 0.03));
	const radius = arm * 0.45;

	const pushCrosshair = (pt: Point2D) => {
		markers.push({ type: 'circle', x: pt.x, y: pt.y, r: radius });
		markers.push({ type: 'line', startX: pt.x - arm, startY: pt.y, endX: pt.x + arm, endY: pt.y });
		markers.push({ type: 'line', startX: pt.x, startY: pt.y - arm, endX: pt.x, endY: pt.y + arm });
	};

	if (p1) {
		pushCrosshair(p1);
	}
	if (p2) {
		pushCrosshair(p2);
	}
	if (p1 && p2) {
		markers.push({ type: 'line', startX: p1.x, startY: p1.y, endX: p2.x, endY: p2.y });
	}
	return markers;
}

export type PolylineFailureReason = 'empty' | 'closed_shape' | 'coincident_endpoints' | 'invalid';

export interface PolylineExtractionSuccess {
	ok: true;
	p1: Point2D;
	p2: Point2D;
	vertexCount: number;
}

export interface PolylineExtractionFailure {
	ok: false;
	reason: PolylineFailureReason;
}

export type PolylineExtractionResult = PolylineExtractionSuccess | PolylineExtractionFailure;

function isFiniteNumber(value: unknown): value is number {
	return typeof value === 'number' && Number.isFinite(value);
}

/** Extract start and end points from a PCB polyline polygon source array. */
export function extractPolylineEndpoints(source: unknown): PolylineExtractionResult {
	if (!Array.isArray(source) || source.length === 0) {
		return { ok: false, reason: 'empty' };
	}

	let arr: Array<unknown> = source;
	if (Array.isArray(source[0])) {
		if (source.length > 1) {
			return { ok: false, reason: 'closed_shape' };
		}
		arr = source[0];
		if (!Array.isArray(arr) || arr.length === 0) {
			return { ok: false, reason: 'empty' };
		}
	}

	let mode: 'L' | 'ARC' | 'CARC' | 'C' = 'L';
	const vertices: Array<Point2D> = [];
	let i = 0;

	while (i < arr.length) {
		const token = arr[i];
		if (typeof token === 'string') {
			const cmd = token.trim().toUpperCase();
			if (cmd === 'R' || cmd === 'CIRCLE') {
				return { ok: false, reason: 'closed_shape' };
			}
			if (cmd === 'L' || cmd === 'ARC' || cmd === 'CARC' || cmd === 'C') {
				mode = cmd;
				i += 1;
				continue;
			}
			return { ok: false, reason: 'invalid' };
		}

		if (mode === 'L') {
			if (!isFiniteNumber(arr[i]) || !isFiniteNumber(arr[i + 1])) {
				return { ok: false, reason: 'invalid' };
			}
			vertices.push({ x: arr[i] as number, y: arr[i + 1] as number });
			i += 2;
		}
		else if (mode === 'ARC' || mode === 'CARC') {
			if (!isFiniteNumber(arr[i]) || !isFiniteNumber(arr[i + 1]) || !isFiniteNumber(arr[i + 2])) {
				return { ok: false, reason: 'invalid' };
			}
			vertices.push({ x: arr[i + 1] as number, y: arr[i + 2] as number });
			i += 3;
		}
		else {
			if (
				!isFiniteNumber(arr[i])
				|| !isFiniteNumber(arr[i + 1])
				|| !isFiniteNumber(arr[i + 2])
				|| !isFiniteNumber(arr[i + 3])
				|| !isFiniteNumber(arr[i + 4])
				|| !isFiniteNumber(arr[i + 5])
			) {
				return { ok: false, reason: 'invalid' };
			}
			vertices.push({ x: arr[i + 4] as number, y: arr[i + 5] as number });
			i += 6;
		}
	}

	if (vertices.length < 2) {
		return { ok: false, reason: 'invalid' };
	}

	const p1 = vertices[0];
	const p2 = vertices[vertices.length - 1];
	if (Math.hypot(p2.x - p1.x, p2.y - p1.y) < 1e-6) {
		return { ok: false, reason: 'coincident_endpoints' };
	}

	return { ok: true, p1, p2, vertexCount: vertices.length };
}
