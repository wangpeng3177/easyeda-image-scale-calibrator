/* eslint-disable test/no-import-node-test */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
	buildCalibrationMarkers,
	calculateCalibration,
	formatLength,
	fromMil,
	measureSpanMil,
	toMil,
} from '../src/calibration-math.ts';

function approxEqual(actual, expected, tol = 1e-4) {
	assert.ok(
		Math.abs(actual - expected) <= tol,
		`Expected ${actual} to be within ${tol} of ${expected} (diff=${Math.abs(actual - expected)})`,
	);
}

const baseImage = {
	id: 'obj1',
	kind: 'object',
	x: 1000,
	y: 2000,
	width: 800,
	height: 600,
	rotation: 0,
	mirror: false,
	layer: 13,
	locked: false,
	label: 'board.png',
};

test('unit conversions between mm, mil, and inch are exact', () => {
	approxEqual(toMil(25.4, 'mm'), 1000, 1e-9);
	approxEqual(toMil(1, 'inch'), 1000, 1e-9);
	approxEqual(toMil(500, 'mil'), 500, 1e-9);

	approxEqual(fromMil(1000, 'mm'), 25.4, 1e-9);
	approxEqual(fromMil(1000, 'inch'), 1, 1e-9);
	approxEqual(fromMil(250, 'mil'), 250, 1e-9);

	// Round-trip
	approxEqual(fromMil(toMil(37.125, 'mm'), 'mm'), 37.125, 1e-9);
	assert.equal(formatLength(toMil(12.5, 'mm'), 'mm', 2), '12.50');
});

test('uniform scaling with point1 anchor keeps P1 fixed and hits target distance at multiple rotations', () => {
	const p1 = { x: 1200, y: 1850 };
	const p2 = { x: 1500, y: 1450 }; // distance = 500 mil
	const targetMm = 25.4; // 1000 mil -> exact 2x scale

	for (const rotation of [0, 45, 90, 180, 270]) {
		for (const mirror of [false, true]) {
			const res = calculateCalibration({
				image: { ...baseImage, rotation, mirror },
				p1,
				p2,
				targetValue: targetMm,
				unit: 'mm',
				measureBasis: 'distance',
				scaleMode: 'uniform',
				anchorMode: 'point1',
			});

			approxEqual(res.scaleX, 2);
			approxEqual(res.scaleY, 2);
			approxEqual(res.newWidth, 1600);
			approxEqual(res.newHeight, 1200);
			approxEqual(res.newP1.x, p1.x);
			approxEqual(res.newP1.y, p1.y);
			approxEqual(Math.hypot(res.newP2.x - res.newP1.x, res.newP2.y - res.newP1.y), 1000, 1e-3);
			// Top-left shifted away from P1 by 2x
			approxEqual(res.newX, p1.x + 2 * (baseImage.x - p1.x));
			approxEqual(res.newY, p1.y + 2 * (baseImage.y - p1.y));
		}
	}
});

test('center anchor keeps geometric center stationary across 0 and 90 degree rotations', () => {
	const p1 = { x: 1100, y: 1900 };
	const p2 = { x: 1300, y: 1900 }; // 200 mil
	// Scale 2x (400 mil)
	const res0 = calculateCalibration({
		image: { ...baseImage, rotation: 0 },
		p1,
		p2,
		targetValue: 400,
		unit: 'mil',
		measureBasis: 'distance',
		scaleMode: 'uniform',
		anchorMode: 'center',
	});

	// Old center: (1000 + 400, 2000 - 300) = (1400, 1700)
	// New size: 1600 x 1200 -> new topLeft = (1400 - 800, 1700 + 600) = (600, 2300)
	approxEqual(res0.newX, 600);
	approxEqual(res0.newY, 2300);

	const res90 = calculateCalibration({
		image: { ...baseImage, rotation: 90 },
		p1,
		p2,
		targetValue: 400,
		unit: 'mil',
		measureBasis: 'distance',
		scaleMode: 'uniform',
		anchorMode: 'center',
		rotationCcw: true,
	});
	// At +90 deg CCW: (400, -300) -> (300, 400); center = (1300, 2400).
	// New half offset: (800, -600) -> (600, 800); newTopLeft = (1300 - 600, 2400 - 800) = (700, 1600).
	approxEqual(res90.newX, 700);
	approxEqual(res90.newY, 1600);
});

test('topLeft anchor keeps topLeft stationary', () => {
	const res = calculateCalibration({
		image: baseImage,
		p1: { x: 1100, y: 1900 },
		p2: { x: 1300, y: 1900 },
		targetValue: 100,
		unit: 'mil',
		measureBasis: 'distance',
		scaleMode: 'uniform',
		anchorMode: 'topLeft',
	});
	approxEqual(res.newX, baseImage.x);
	approxEqual(res.newY, baseImage.y);
	approxEqual(res.newWidth, 400);
	approxEqual(res.newHeight, 300);
});

test('dx and dy measureBasis ignore slight orthogonal hand jitter', () => {
	const p1 = { x: 1000, y: 1000 };
	const p2 = { x: 1500, y: 1012 }; // dx = 500 mil, dy = 12 mil
	approxEqual(measureSpanMil(p1, p2, 'dx'), 500);
	approxEqual(measureSpanMil(p1, p2, 'dy'), 12);

	const resDx = calculateCalibration({
		image: baseImage,
		p1,
		p2,
		targetValue: 1000,
		unit: 'mil',
		measureBasis: 'dx',
		scaleMode: 'uniform',
		anchorMode: 'point1',
	});
	approxEqual(resDx.scaleX, 2);
	approxEqual(resDx.newWidth, 1600);
	approxEqual(resDx.newHeight, 1200);
});

test('widthOnly and heightOnly stretch handle 0 and 90 degree orientations properly', () => {
	const p1 = { x: 1000, y: 2000 };
	const p2 = { x: 1400, y: 1700 }; // dx=400, dy=300

	const resW0 = calculateCalibration({
		image: { ...baseImage, rotation: 0 },
		p1,
		p2,
		targetValue: 800,
		unit: 'mil',
		measureBasis: 'dx',
		scaleMode: 'widthOnly',
		anchorMode: 'point1',
	});
	approxEqual(resW0.newWidth, 1600);
	approxEqual(resW0.newHeight, 600);

	// Rotated 90 deg: canvas horizontal stretch maps to image height!
	const resW90 = calculateCalibration({
		image: { ...baseImage, rotation: 90 },
		p1,
		p2,
		targetValue: 800,
		unit: 'mil',
		measureBasis: 'dx',
		scaleMode: 'widthOnly',
		anchorMode: 'point1',
	});
	approxEqual(resW90.newWidth, 800);
	approxEqual(resW90.newHeight, 1200);
});

test('validation rejects coincident points, invalid target, and extreme ratios', () => {
	assert.throws(() => calculateCalibration({
		image: baseImage,
		p1: { x: 100, y: 100 },
		p2: { x: 100, y: 100 },
		targetValue: 10,
		unit: 'mm',
		measureBasis: 'distance',
		scaleMode: 'uniform',
		anchorMode: 'point1',
	}));

	assert.throws(() => calculateCalibration({
		image: baseImage,
		p1: { x: 100, y: 100 },
		p2: { x: 200, y: 100 },
		targetValue: -5,
		unit: 'mm',
		measureBasis: 'distance',
		scaleMode: 'uniform',
		anchorMode: 'point1',
	}));

	assert.throws(() => calculateCalibration({
		image: baseImage,
		p1: { x: 100, y: 100 },
		p2: { x: 101, y: 100 }, // 1 mil
		targetValue: 2000, // > 1000x
		unit: 'mil',
		measureBasis: 'distance',
		scaleMode: 'uniform',
		anchorMode: 'point1',
	}));
});

test('buildCalibrationMarkers produces crosshairs and connecting line', () => {
	const m1 = buildCalibrationMarkers({ x: 100, y: 200 }, null, baseImage);
	assert.equal(m1.length, 3); // 1 circle + 2 crosshair lines

	const m2 = buildCalibrationMarkers({ x: 100, y: 200 }, { x: 500, y: 200 }, baseImage);
	assert.equal(m2.length, 7); // 2*(circle+2 lines) + 1 connecting line
});
