import type {
	AnchorMode,
	DisplayUnit,
	ImageGeometry,
	ImageKind,
	MeasureBasis,
	Point2D,
	PolylineFailureReason,
	ScaleMode,
} from './calibration-math';
import extensionConfig from '../extension.json' with { type: 'json' };
import {
	buildCalibrationMarkers,
	calculateCalibration,
	extractPolylineEndpoints,
	formatLength,
	measureSpanMil,
} from './calibration-math';

const IFRAME_ID = 'pcb-image-scale-calibrator-panel';
const TOPIC_STATE = 'img-scale-cal:state';
const TOPIC_RPC = 'img-scale-cal:rpc';
const TOPIC_CMD = 'img-scale-cal:cmd';
const TOPIC_REPLY = 'img-scale-cal:reply';
const STORAGE_STATE_KEY = 'imgScaleCalState';
const STORAGE_PREFS_KEY = 'imgScaleCalPrefs';
const PICK_TOAST_ID = 'img-scale-cal-pick-tip';
const EVENT_SELECT_ID = 'img-scale-cal-mouse-select';

const SHORTCUT_PICK_F: TSYS_ShortcutKeys = ['F2'];
const SHORTCUT_P1_F: TSYS_ShortcutKeys = ['F7'];
const SHORTCUT_P2_F: TSYS_ShortcutKeys = ['F8'];
const SHORTCUT_PICK_ALT: TSYS_ShortcutKeys = ['ALT', 'Q'];
const ALL_CLEANUP_SHORTCUTS: Array<TSYS_ShortcutKeys> = [
	SHORTCUT_PICK_F,
	SHORTCUT_P1_F,
	SHORTCUT_P2_F,
	SHORTCUT_PICK_ALT,
	['ALT', '1'],
	['ALT', '2'],
];
const SHORTCUT_DOCS: Array<ESYS_ShortcutKeyEffectiveEditorRange> = [4, 5];
const SHORTCUT_SCENES: Array<ESYS_ShortcutKeyEffectiveEditorScene> = [1, 2, 3, 4, 5];

const LAYER_FALLBACK_NAMES: Record<number, string> = {
	1: '顶层',
	2: '底层',
	3: '顶层丝印',
	4: '底层丝印',
	5: '顶层阻焊',
	6: '底层阻焊',
	7: '顶层锡膏',
	8: '底层锡膏',
	9: '顶层装配',
	10: '底层装配',
	11: '板框层',
	12: '多层',
	13: '文档层',
	14: '机械层',
};

export type SourceRefKind = 'line' | 'polyline' | 'arc' | 'dimension';

export interface CalibratorPrefs {
	unit: DisplayUnit;
	measureBasis: MeasureBasis;
	scaleMode: ScaleMode;
	anchorMode: AnchorMode;
	lockAfterScale: boolean;
	deleteRefLine: boolean;
}

export interface CalibratorSnapshot {
	updatedAt: number;
	docType: number | null;
	images: Array<ImageGeometry>;
	selectedTargetId: string | null;
	autoDetected: boolean;
	selectionBadge: 'canvas' | 'auto' | 'manual';
	p1: Point2D | null;
	p2: Point2D | null;
	sourceLineId: string | null;
	pickingActive: boolean;
	prefs: CalibratorPrefs;
	lastNotice?: { type: 'success' | 'warn' | 'error' | 'info'; text: string };
}

interface SessionState {
	panelOpen: boolean;
	pickingActive: boolean;
	shortcutsRegistered: boolean;
	mouseListenerRegistered: boolean;
	busInitialized: boolean;
	pickToastOpen: boolean;
	isPickingInFlight: boolean;
	lastPickTimestamp: number;
	lastPickCompletedAt: number;
	cachedImages: Array<ImageGeometry>;
	handledReqIds: Set<string>;
	selectedTargetId: string | null;
	selectedTargetKind: ImageKind | null;
	autoDetected: boolean;
	selectionBadge: 'canvas' | 'auto' | 'manual';
	p1: Point2D | null;
	p2: Point2D | null;
	sourceLineId: string | null;
	sourceRefKind: SourceRefKind | null;
	activeTabId: string | null;
	prefs: CalibratorPrefs;
	lastNotice?: { type: 'success' | 'warn' | 'error' | 'info'; text: string };
}

const DEFAULT_PREFS: CalibratorPrefs = {
	unit: 'mm',
	measureBasis: 'distance',
	scaleMode: 'uniform',
	anchorMode: 'point1',
	lockAfterScale: false,
	deleteRefLine: false,
};

const session: SessionState = {
	panelOpen: false,
	pickingActive: false,
	shortcutsRegistered: false,
	mouseListenerRegistered: false,
	busInitialized: false,
	pickToastOpen: false,
	isPickingInFlight: false,
	lastPickTimestamp: 0,
	lastPickCompletedAt: 0,
	cachedImages: [],
	handledReqIds: new Set<string>(),
	selectedTargetId: null,
	selectedTargetKind: null,
	autoDetected: false,
	selectionBadge: 'manual',
	p1: null,
	p2: null,
	sourceLineId: null,
	sourceRefKind: null,
	activeTabId: null,
	prefs: { ...DEFAULT_PREFS },
};

// eslint-disable-next-line unused-imports/no-unused-vars
export function activate(status?: 'onStartupFinished', arg?: string): void {
	ensureBusHandlers();
}

export function showAbout(): void {
	eda.sys_Dialog.showInformationMessage(
		`PCB参考图 1:1 校准 v${extensionConfig.version}\n\n`
		+ '用途：将导入 PCB / 封装的图片按图中任意两点的真实物理距离一键缩放到 1:1 实际尺寸。\n\n'
		+ '操作方式：\n'
		+ '1. 打开校准面板并选择目标图片；\n'
		+ '2. 在画布上对准第 1 个参考点按 F2（或 Alt+Q），再对准第 2 个参考点按 F2（或先画一条直线再点击读取）；\n'
		+ '3. 输入两点真实物理距离并点击「一键校准缩放」。\n\n'
		+ '快捷键：F2 顺序取点 | F7 重设点 1 | F8 重设点 2 | Alt+Q 备用',
		'关于 PCB参考图 1:1 校准',
		'知道了',
	);
}

export async function openCalibrator(): Promise<void> {
	const doc = await eda.dmt_SelectControl.getCurrentDocumentInfo();
	if (!doc || (doc.documentType !== 3 && doc.documentType !== 4)) {
		eda.sys_Message.showToastMessage('请先打开 PCB 或封装文档后再使用图片校准', ESYS_ToastMessageType.WARNING, 3);
		return;
	}

	session.activeTabId = doc.tabId;
	await loadPrefsFromStorage();
	ensureBusHandlers();
	await registerCalibratorShortcuts(true);
	registerCanvasSelectListener();
	await refreshCanvasImages(true);
	await syncSnapshot();

	if (session.panelOpen) {
		const shown = await eda.sys_IFrame.showIFrame(IFRAME_ID);
		if (shown) {
			await syncSnapshot();
			return;
		}
		session.panelOpen = false;
	}

	const opened = await eda.sys_IFrame.openIFrame('/iframe/index.html', 376, 598, IFRAME_ID, {
		title: 'PCB参考图 1:1 校准',
		minimizeButton: true,
		maximizeButton: false,
		grayscaleMask: false,
		onBeforeCloseCallFn: async () => {
			await cleanupSession();
			return true;
		},
		buttonCallbackFn: async (button) => {
			if (button === 'close') {
				await cleanupSession();
			}
		},
	});

	session.panelOpen = Boolean(opened);
	if (opened) {
		await syncSnapshot();
	}
}

async function loadPrefsFromStorage(): Promise<void> {
	try {
		const raw = await eda.sys_Storage.getExtensionUserConfig(STORAGE_PREFS_KEY);
		if (raw && typeof raw === 'object') {
			session.prefs = { ...DEFAULT_PREFS, ...(raw as Partial<CalibratorPrefs>) };
		}
		else if (typeof raw === 'string' && raw.trim()) {
			session.prefs = { ...DEFAULT_PREFS, ...(JSON.parse(raw) as Partial<CalibratorPrefs>) };
		}
	}
	catch {
		session.prefs = { ...DEFAULT_PREFS };
	}
}

async function savePrefsToStorage(prefs: Partial<CalibratorPrefs>): Promise<void> {
	session.prefs = { ...session.prefs, ...prefs };
	try {
		await eda.sys_Storage.setExtensionUserConfig(STORAGE_PREFS_KEY, session.prefs);
	}
	catch {
		// Ignore non-critical preference save failure
	}
}

async function getLayerNameMap(): Promise<Record<number, string>> {
	const map: Record<number, string> = { ...LAYER_FALLBACK_NAMES };
	try {
		const layers = await eda.pcb_Layer.getAllLayers();
		if (Array.isArray(layers)) {
			for (const layer of layers) {
				if (typeof layer?.id === 'number' && layer?.name) {
					map[layer.id] = layer.name;
				}
			}
		}
	}
	catch {
		// Fallback map is sufficient
	}
	return map;
}

async function toCanvasCoords(x: number, y: number): Promise<Point2D> {
	try {
		const c = await eda.pcb_Document.convertDataOriginToCanvasOrigin(x, y);
		if (c && Number.isFinite(c.x) && Number.isFinite(c.y)) {
			return { x: c.x, y: c.y };
		}
	}
	catch {
		// Fallback to data coordinates
	}
	return { x, y };
}

async function fetchAllCanvasImages(): Promise<Array<ImageGeometry>> {
	const layerMap = await getLayerNameMap();
	const result: Array<ImageGeometry> = [];

	let objects: Array<IPCB_PrimitiveObject> = [];
	try {
		objects = (await eda.pcb_PrimitiveObject.getAll()) || [];
	}
	catch {
		objects = [];
	}

	let images: Array<IPCB_PrimitiveImage> = [];
	try {
		images = (await eda.pcb_PrimitiveImage.getAll()) || [];
	}
	catch {
		images = [];
	}

	const imgIdSet = new Set<string>(images.map(img => img.getState_PrimitiveId()));
	const seenIds = new Set<string>();

	for (const obj of objects) {
		const id = obj.getState_PrimitiveId();
		if (seenIds.has(id)) {
			continue;
		}
		const hasBinary = Boolean(obj.getState_BinaryData()) || Boolean(obj.getState_FileName());
		if (!hasBinary && imgIdSet.has(id)) {
			continue;
		}
		seenIds.add(id);
		const layer = Number(obj.getState_Layer() ?? 13);
		const layerName = layerMap[layer] || `层 ${layer}`;
		const displayName = obj.getState_FileName() || '位图/彩印';
		const x = Number(obj.getState_TopLeftX() ?? 0);
		const y = Number(obj.getState_TopLeftY() ?? 0);
		const canvasPt = await toCanvasCoords(x, y);
		result.push({
			id,
			kind: 'object',
			x,
			y,
			width: Number(obj.getState_Width()),
			height: Number(obj.getState_Height()),
			rotation: Number(obj.getState_Rotation() ?? 0),
			mirror: Boolean(obj.getState_Mirror()),
			layer,
			locked: Boolean(obj.getState_PrimitiveLock()),
			displayName,
			layerName,
			canvasX: canvasPt.x,
			canvasY: canvasPt.y,
			label: `${displayName} · ${layerName}`,
		});
	}

	for (const img of images) {
		const id = img.getState_PrimitiveId();
		if (seenIds.has(id)) {
			continue;
		}
		seenIds.add(id);
		const layer = Number(img.getState_Layer() ?? 13);
		const layerName = layerMap[layer] || `层 ${layer}`;
		const displayName = '矢量图';
		const x = Number(img.getState_X());
		const y = Number(img.getState_Y());
		const canvasPt = await toCanvasCoords(x, y);
		result.push({
			id,
			kind: 'image',
			x,
			y,
			width: Number(img.getState_Width()),
			height: Number(img.getState_Height()),
			rotation: Number(img.getState_Rotation() ?? 0),
			mirror: Boolean(img.getState_HorizonMirror()),
			layer,
			locked: Boolean(img.getState_PrimitiveLock()),
			displayName,
			layerName,
			canvasX: canvasPt.x,
			canvasY: canvasPt.y,
			label: `${displayName} · ${layerName}`,
		});
	}

	result.sort((a, b) => {
		const ax = a.canvasX ?? a.x;
		const bx = b.canvasX ?? b.x;
		if (Math.abs(ax - bx) > 1) {
			return ax - bx;
		}
		const ay = a.canvasY ?? a.y;
		const by = b.canvasY ?? b.y;
		if (Math.abs(ay - by) > 1) {
			return by - ay;
		}
		return a.id.localeCompare(b.id);
	});

	result.forEach((item, idx) => {
		const num = idx + 1;
		item.index = num;
		item.label = `#${num} ${item.displayName ?? ''} · ${item.layerName ?? ''}`;
	});

	return result;
}

async function refreshCanvasImages(preferCanvasSelection = true): Promise<Array<ImageGeometry>> {
	const images = await fetchAllCanvasImages();
	let nextId: string | null = null;
	let nextKind: ImageKind | null = null;
	let autoDetected = false;
	let selectionBadge: 'canvas' | 'auto' | 'manual' = session.selectionBadge;

	if (preferCanvasSelection) {
		try {
			const selected = (await eda.pcb_SelectControl.getAllSelectedPrimitives()) || [];
			for (const prim of selected) {
				const pId = prim.getState_PrimitiveId();
				const matched = images.find(item => item.id === pId);
				if (matched) {
					nextId = matched.id;
					nextKind = matched.kind;
					autoDetected = true;
					selectionBadge = 'canvas';
					break;
				}
			}
		}
		catch {
			// Ignore selection lookup error
		}
	}

	if (!nextId && session.selectedTargetId) {
		const existing = images.find(item => item.id === session.selectedTargetId);
		if (existing) {
			nextId = existing.id;
			nextKind = existing.kind;
		}
	}

	if (!nextId && images.length > 0) {
		nextId = images[0].id;
		nextKind = images[0].kind;
		autoDetected = images.length === 1;
		selectionBadge = images.length === 1 ? 'auto' : 'manual';
	}

	session.selectedTargetId = nextId;
	session.selectedTargetKind = nextKind;
	session.autoDetected = autoDetected;
	session.selectionBadge = nextId ? selectionBadge : 'manual';
	session.cachedImages = images;
	return images;
}

async function getActiveTabId(): Promise<string | undefined> {
	try {
		const doc = await eda.dmt_SelectControl.getCurrentDocumentInfo();
		if (doc?.tabId) {
			session.activeTabId = doc.tabId;
		}
		return doc?.tabId ?? session.activeTabId ?? undefined;
	}
	catch {
		return session.activeTabId ?? undefined;
	}
}

async function clearMarkers(): Promise<void> {
	const tabId = await getActiveTabId();
	try {
		await eda.dmt_EditorControl.removeIndicatorMarkers(tabId);
	}
	catch {
		// Ignore marker clear errors
	}
}

async function redrawMarkers(targetImg?: ImageGeometry | null): Promise<void> {
	const tabId = await getActiveTabId();
	try {
		await eda.dmt_EditorControl.removeIndicatorMarkers(tabId);
		if (!session.p1 && !session.p2) {
			return;
		}
		const shapes = buildCalibrationMarkers(session.p1, session.p2, targetImg ?? null);
		if (shapes.length > 0) {
			await eda.dmt_EditorControl.generateIndicatorMarkers(
				shapes as Array<IDMT_IndicatorMarkerShape>,
				{ r: 0, g: 210, b: 255, alpha: 1 },
				2,
				false,
				tabId,
			);
		}
	}
	catch {
		// Ignore marker draw errors
	}
}

async function buildSnapshot(images?: Array<ImageGeometry>): Promise<CalibratorSnapshot> {
	let docType: number | null = null;
	try {
		const doc = await eda.dmt_SelectControl.getCurrentDocumentInfo();
		docType = doc?.documentType ?? null;
	}
	catch {
		docType = null;
	}

	const list = images ?? (await refreshCanvasImages(false));
	return {
		updatedAt: Date.now(),
		docType,
		images: list,
		selectedTargetId: session.selectedTargetId,
		autoDetected: session.autoDetected,
		selectionBadge: session.selectionBadge,
		p1: session.p1,
		p2: session.p2,
		sourceLineId: session.sourceLineId,
		pickingActive: session.pickingActive,
		prefs: { ...session.prefs },
		lastNotice: session.lastNotice,
	};
}

async function syncSnapshot(images?: Array<ImageGeometry>): Promise<CalibratorSnapshot> {
	const snap = await buildSnapshot(images);
	try {
		eda.sys_MessageBus.publish(TOPIC_STATE, snap);
	}
	catch {
		// Ignore if bus not ready
	}
	try {
		await eda.sys_Storage.setExtensionUserConfig(STORAGE_STATE_KEY, snap);
	}
	catch {
		// Ignore storage sync failure
	}
	return snap;
}

function showPickTipToast(text: string): void {
	try {
		const msgApi = eda.sys_Message as unknown as {
			showToastMessage: (
				message: string,
				messageType?: ESYS_ToastMessageType,
				timer?: number,
				bottomPanel?: unknown,
				buttonTitle?: string,
				buttonCallbackFn?: string,
				id?: string,
			) => void;
			updateToastMessage?: (id: string, message: string) => void;
		};
		if (session.pickToastOpen && typeof msgApi.updateToastMessage === 'function') {
			msgApi.updateToastMessage(PICK_TOAST_ID, text);
		}
		else {
			msgApi.showToastMessage(text, ESYS_ToastMessageType.INFO, 0, undefined, undefined, undefined, PICK_TOAST_ID);
			session.pickToastOpen = true;
		}
	}
	catch {
		// Never abort picking if toast notification fails
	}
}

function closePickTipToast(): void {
	if (!session.pickToastOpen) {
		return;
	}
	session.pickToastOpen = false;
	try {
		const msgApi = eda.sys_Message as unknown as {
			closeToastMessage?: (id: string) => void;
		};
		if (typeof msgApi.closeToastMessage === 'function') {
			msgApi.closeToastMessage(PICK_TOAST_ID);
		}
	}
	catch {
		// Ignore close errors
	}
}

async function clearShortcutDuplicates(): Promise<void> {
	for (const key of ALL_CLEANUP_SHORTCUTS) {
		for (let i = 0; i < 6; i++) {
			try {
				const removed = await eda.sys_ShortcutKey.unregisterShortcutKey(key);
				if (!removed) {
					break;
				}
			}
			catch {
				break;
			}
		}
	}
}

async function registerCalibratorShortcuts(force = false): Promise<void> {
	if (session.shortcutsRegistered && !force) {
		return;
	}
	try {
		await clearShortcutDuplicates();
		await eda.sys_ShortcutKey.registerShortcutKey(
			SHORTCUT_PICK_F,
			'图片校准：拾取参考点 (点1→点2)',
			() => {
				void handlePickPointShortcut('next', false);
			},
			SHORTCUT_DOCS,
			SHORTCUT_SCENES,
		);
		await eda.sys_ShortcutKey.registerShortcutKey(
			SHORTCUT_P1_F,
			'图片校准：重设点 1',
			() => {
				void handlePickPointShortcut('p1', false);
			},
			SHORTCUT_DOCS,
			SHORTCUT_SCENES,
		);
		await eda.sys_ShortcutKey.registerShortcutKey(
			SHORTCUT_P2_F,
			'图片校准：重设点 2',
			() => {
				void handlePickPointShortcut('p2', false);
			},
			SHORTCUT_DOCS,
			SHORTCUT_SCENES,
		);
		await eda.sys_ShortcutKey.registerShortcutKey(
			SHORTCUT_PICK_ALT,
			'图片校准：拾取参考点 (备用 Alt+Q)',
			() => {
				void handlePickPointShortcut('next', false);
			},
			SHORTCUT_DOCS,
			SHORTCUT_SCENES,
		);
		session.shortcutsRegistered = true;
	}
	catch {
		session.shortcutsRegistered = false;
	}
}

async function unregisterCalibratorShortcuts(): Promise<void> {
	await clearShortcutDuplicates();
	session.shortcutsRegistered = false;
}

async function handlePickPointShortcut(
	mode: 'next' | 'p1' | 'p2',
	fromIframe = false,
): Promise<CalibratorSnapshot | undefined> {
	if (!fromIframe && !session.panelOpen) {
		return undefined;
	}
	if (session.isPickingInFlight) {
		return undefined;
	}
	const now = Date.now();
	if (now - session.lastPickTimestamp < 350 || now - session.lastPickCompletedAt < 350) {
		return undefined;
	}
	session.isPickingInFlight = true;
	session.lastPickTimestamp = now;

	try {
		const doc = await eda.dmt_SelectControl.getCurrentDocumentInfo();
		if (!doc || (doc.documentType !== 3 && doc.documentType !== 4)) {
			eda.sys_Message.showToastMessage('请切换到 PCB 或封装画布后再按快捷键取点', ESYS_ToastMessageType.WARNING, 2);
			return undefined;
		}

		const pos = await eda.pcb_SelectControl.getCurrentMousePosition();
		if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.y)) {
			session.lastNotice = {
				type: 'warn',
				text: '未检测到画布光标：请先将鼠标移到 PCB 画布上的图片位置，再按 F2（或 Alt+Q）取点',
			};
			eda.sys_Message.showToastMessage('请先将鼠标移到画布上的图片位置，再按 F2 取点', ESYS_ToastMessageType.WARNING, 2);
			return await syncSnapshot(session.cachedImages.length > 0 ? session.cachedImages : undefined);
		}

		const pt: Point2D = { x: pos.x, y: pos.y };
		const images = session.cachedImages.length > 0 ? session.cachedImages : await refreshCanvasImages(false);

		// Guard against accidental double-trigger or unmoved cursor picking the same spot as Point 1
		if (mode === 'next' && session.p1 && !session.p2) {
			const deltaMil = Math.hypot(pt.x - session.p1.x, pt.y - session.p1.y);
			if (deltaMil < 0.5) {
				session.pickingActive = true;
				session.lastNotice = {
					type: 'warn',
					text: '光标仍在点 1 原位（已防重复取点），请将鼠标移动到第 2 个参考点后再按 F2',
				};
				eda.sys_Message.showToastMessage('请移动鼠标到第 2 个点再按 F2', ESYS_ToastMessageType.WARNING, 2);
				return await syncSnapshot(images);
			}
		}

		session.sourceLineId = null;
		session.sourceRefKind = null;

		if (mode === 'p1' || (mode === 'next' && (!session.p1 || (session.p1 && session.p2)))) {
			session.p1 = pt;
			if (mode === 'next') {
				session.p2 = null;
			}
			session.pickingActive = true;
			session.lastNotice = {
				type: 'info',
				text: `已拾取点 1 (${formatLength(pt.x, session.prefs.unit)}, ${formatLength(pt.y, session.prefs.unit)} ${session.prefs.unit})，请移动鼠标到第 2 点再按 F2`,
			};
			showPickTipToast('已拾取点 1，请对准第 2 个点再按 F2');
		}
		else {
			session.p2 = pt;
			session.pickingActive = false;
			closePickTipToast();

			if (session.p1) {
				const distMil = measureSpanMil(session.p1, session.p2, session.prefs.measureBasis);
				const distStr = formatLength(distMil, session.prefs.unit);
				session.lastNotice = {
					type: 'success',
					text: `两点已就绪，当前测量距离：${distStr} ${session.prefs.unit}，请输入真实距离后点击校准`,
				};
				eda.sys_Message.showToastMessage(`已拾取两点 (${distStr} ${session.prefs.unit})`, ESYS_ToastMessageType.SUCCESS, 2);
			}
		}

		const targetImg = images.find(item => item.id === session.selectedTargetId) ?? null;
		await redrawMarkers(targetImg);
		return await syncSnapshot(images);
	}
	catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		session.lastNotice = { type: 'error', text: `取点失败：${message}` };
		try {
			eda.sys_Message.showToastMessage(`取点失败：${message}`, ESYS_ToastMessageType.ERROR, 3);
		}
		catch {
			// Ignore toast failure
		}
		return await syncSnapshot();
	}
	finally {
		session.lastPickCompletedAt = Date.now();
		session.isPickingInFlight = false;
	}
}

async function togglePicking(active?: boolean): Promise<CalibratorSnapshot> {
	const next = active ?? !session.pickingActive;
	session.pickingActive = next;
	if (next) {
		await registerCalibratorShortcuts();
		const tip = !session.p1 || (session.p1 && session.p2)
			? '取点模式：移动鼠标到图片第 1 个点，按 F2'
			: '取点模式：移动鼠标到图片第 2 个点，按 F2';
		showPickTipToast(tip);
		session.lastNotice = { type: 'info', text: '已开启画布取点模式：将鼠标移至 PCB 画布，按 F2 取点 1，再按 F2 取点 2（备用 Alt+Q）' };
	}
	else {
		closePickTipToast();
		session.lastNotice = undefined;
	}
	return syncSnapshot();
}

async function clearPoints(): Promise<CalibratorSnapshot> {
	session.p1 = null;
	session.p2 = null;
	session.sourceLineId = null;
	session.sourceRefKind = null;
	session.pickingActive = false;
	session.lastNotice = undefined;
	closePickTipToast();
	await clearMarkers();
	return syncSnapshot();
}

function registerCanvasSelectListener(): void {
	if (session.mouseListenerRegistered) {
		return;
	}
	try {
		eda.pcb_Event.removeEventListener(EVENT_SELECT_ID);
	}
	catch {
		// Ignore cleanup if not previously registered
	}
	try {
		eda.pcb_Event.addMouseEventListener(
			EVENT_SELECT_ID,
			EPCB_MouseEventType.SELECTED,
			async (_eventType, props) => {
				if (!session.panelOpen || !Array.isArray(props)) {
					return;
				}
				const hit = props.find(
					p => p?.primitiveType === EPCB_PrimitiveType.IMAGE || p?.primitiveType === EPCB_PrimitiveType.OBJECT,
				);
				if (!hit?.primitiveId || hit.primitiveId === session.selectedTargetId) {
					return;
				}
				const images = await fetchAllCanvasImages();
				const matched = images.find(item => item.id === hit.primitiveId);
				if (!matched) {
					return;
				}
				session.selectedTargetId = matched.id;
				session.selectedTargetKind = matched.kind;
				session.autoDetected = true;
				session.selectionBadge = 'canvas';
				await syncSnapshot(images);
			},
			false,
		);
		session.mouseListenerRegistered = true;
	}
	catch {
		session.mouseListenerRegistered = false;
	}
}

function unregisterCanvasSelectListener(): void {
	try {
		eda.pcb_Event.removeEventListener(EVENT_SELECT_ID);
	}
	catch {
		// Ignore unregister errors
	}
	session.mouseListenerRegistered = false;
}

async function selectTargetImage(
	id: string,
	options: { selectOnCanvas?: boolean; zoomToTarget?: boolean; source?: 'manual' | 'canvas' } = {},
): Promise<CalibratorSnapshot> {
	const { selectOnCanvas = false, zoomToTarget = false, source = 'manual' } = options;
	const images = await fetchAllCanvasImages();
	const found = images.find(item => item.id === id);
	if (found) {
		session.selectedTargetId = found.id;
		session.selectedTargetKind = found.kind;
		session.autoDetected = source === 'canvas';
		session.selectionBadge = source === 'canvas' ? 'canvas' : 'manual';

		if (selectOnCanvas) {
			try {
				await eda.pcb_SelectControl.clearSelected();
				await eda.pcb_SelectControl.doSelectPrimitives([found.id]);
			}
			catch {
				// Ignore selection failure
			}
		}

		if (zoomToTarget) {
			const tabId = await getActiveTabId();
			try {
				await eda.dmt_EditorControl.zoomToSelectedPrimitives(tabId);
			}
			catch {
				// Ignore zoom failure
			}
			const w = formatLength(found.width, session.prefs.unit, 2);
			const h = formatLength(found.height, session.prefs.unit, 2);
			const summary = `已定位到 #${found.index ?? ''} ${found.displayName ?? ''} (${w}×${h} ${session.prefs.unit})`;
			session.lastNotice = { type: 'info', text: summary };
			eda.sys_Message.showToastMessage(summary, ESYS_ToastMessageType.INFO, 2);
		}
	}
	return syncSnapshot(images);
}

function extractDimensionPoints(coords: unknown): [Point2D, Point2D] | null {
	if (!Array.isArray(coords)) {
		return null;
	}
	const nums = coords.map(Number);
	if (nums.some(n => !Number.isFinite(n))) {
		return null;
	}
	if (nums.length >= 8) {
		return [{ x: nums[0], y: nums[1] }, { x: nums[6], y: nums[7] }];
	}
	if (nums.length >= 4) {
		return [{ x: nums[0], y: nums[1] }, { x: nums[2], y: nums[3] }];
	}
	return null;
}

async function importPointsFromSelection(): Promise<CalibratorSnapshot> {
	const images = await refreshCanvasImages(true);
	const selected = (await eda.pcb_SelectControl.getAllSelectedPrimitives()) || [];

	let foundP1: Point2D | null = null;
	let foundP2: Point2D | null = null;
	let sourceLineId: string | null = null;
	let sourceRefKind: SourceRefKind | null = null;
	let sourceLabel = '';
	let polylineRejectReason: PolylineFailureReason | null = null;
	const nonImageTypes: Array<string> = [];

	for (const prim of selected) {
		const type = prim.getState_PrimitiveType();
		if (type && type !== EPCB_PrimitiveType.IMAGE && type !== EPCB_PrimitiveType.OBJECT) {
			nonImageTypes.push(String(type));
		}

		if (type === EPCB_PrimitiveType.LINE) {
			const line = prim as IPCB_PrimitiveLine;
			const p1 = { x: Number(line.getState_StartX()), y: Number(line.getState_StartY()) };
			const p2 = { x: Number(line.getState_EndX()), y: Number(line.getState_EndY()) };
			if (
				Number.isFinite(p1.x)
				&& Number.isFinite(p1.y)
				&& Number.isFinite(p2.x)
				&& Number.isFinite(p2.y)
				&& Math.hypot(p2.x - p1.x, p2.y - p1.y) >= 1e-6
			) {
				foundP1 = p1;
				foundP2 = p2;
				sourceLineId = line.getState_PrimitiveId();
				sourceRefKind = 'line';
				sourceLabel = '导线';
				break;
			}
		}

		if (type === EPCB_PrimitiveType.POLYLINE) {
			const poly = prim as IPCB_PrimitivePolyline;
			const polyObj = poly.getState_Polygon();
			const rawSource = polyObj && typeof polyObj.getSource === 'function' ? polyObj.getSource() : polyObj;
			const extracted = extractPolylineEndpoints(rawSource);
			if (extracted.ok) {
				foundP1 = extracted.p1;
				foundP2 = extracted.p2;
				sourceLineId = poly.getState_PrimitiveId();
				sourceRefKind = 'polyline';
				sourceLabel = extracted.vertexCount > 2 ? '折线（首尾端点）' : '直线';
				break;
			}
			polylineRejectReason = extracted.reason;
		}

		if (type === EPCB_PrimitiveType.DIMENSION) {
			const dim = prim as IPCB_PrimitiveDimension;
			const pts = extractDimensionPoints(dim.getState_CoordinateSet());
			if (pts && Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) >= 1e-6) {
				foundP1 = pts[0];
				foundP2 = pts[1];
				sourceLineId = dim.getState_PrimitiveId();
				sourceRefKind = 'dimension';
				sourceLabel = '尺寸标注';
				break;
			}
		}

		if (type === EPCB_PrimitiveType.ARC) {
			const arc = prim as IPCB_PrimitiveArc;
			const p1 = { x: Number(arc.getState_StartX()), y: Number(arc.getState_StartY()) };
			const p2 = { x: Number(arc.getState_EndX()), y: Number(arc.getState_EndY()) };
			if (
				Number.isFinite(p1.x)
				&& Number.isFinite(p1.y)
				&& Number.isFinite(p2.x)
				&& Number.isFinite(p2.y)
				&& Math.hypot(p2.x - p1.x, p2.y - p1.y) >= 1e-6
			) {
				foundP1 = p1;
				foundP2 = p2;
				sourceLineId = arc.getState_PrimitiveId();
				sourceRefKind = 'arc';
				sourceLabel = '圆弧线';
				break;
			}
		}
	}

	if (!foundP1 || !foundP2) {
		let msg = '未检测到选中的直线、折线或尺寸标注。请先在画布上选中 1 条参考直线/折线/导线/尺寸标注，或直接按 F2 / Alt+Q 取点。';
		let toast = '请先在画布选中一条直线、折线或标注';
		if (polylineRejectReason === 'closed_shape') {
			msg = '选中的图形为矩形或圆形闭合轮廓，无法自动确定两点；请绘制开放的直线/折线、导线或尺寸标注后选中，或按 F2 直接取点。';
			toast = '闭合矩形/圆形无法直接作为两点参考';
		}
		else if (polylineRejectReason === 'coincident_endpoints') {
			msg = '选中的折线首尾端点重合（闭合图形或长度为 0），无法作为两点参考；请绘制开放的直线/折线、导线或尺寸标注，或按 F2 取点。';
			toast = '闭合或零长度折线无法作为两点参考';
		}
		else if (nonImageTypes.length > 0) {
			const typeList = [...new Set(nonImageTypes)].join(', ');
			msg = `当前选中图元类型为 [${typeList}]，暂不支持读取端点。请选中直线/折线、导线、圆弧或尺寸标注，或按 F2 取点。`;
		}

		session.lastNotice = { type: 'warn', text: msg };
		eda.sys_Message.showToastMessage(toast, ESYS_ToastMessageType.WARNING, 3);
		return syncSnapshot(images);
	}

	session.p1 = foundP1;
	session.p2 = foundP2;
	session.sourceLineId = sourceLineId;
	session.sourceRefKind = sourceRefKind;
	session.pickingActive = false;
	closePickTipToast();

	const distMil = measureSpanMil(foundP1, foundP2, session.prefs.measureBasis);
	const distStr = formatLength(distMil, session.prefs.unit);
	session.lastNotice = {
		type: 'success',
		text: `已从选中${sourceLabel}读取两点，当前长度：${distStr} ${session.prefs.unit}`,
	};
	eda.sys_Message.showToastMessage(`已读取${sourceLabel}端点 (${distStr} ${session.prefs.unit})`, ESYS_ToastMessageType.SUCCESS, 2);

	const targetImg = images.find(item => item.id === session.selectedTargetId) ?? null;
	await redrawMarkers(targetImg);
	return syncSnapshot(images);
}

async function fetchFreshImageGeometry(id: string, kindHint: ImageKind | null): Promise<ImageGeometry | null> {
	const layerMap = await getLayerNameMap();

	if (kindHint !== 'image') {
		try {
			const obj = await eda.pcb_PrimitiveObject.get(id);
			if (obj) {
				const layer = Number(obj.getState_Layer() ?? 13);
				const layerName = layerMap[layer] || `层 ${layer}`;
				return {
					id,
					kind: 'object',
					x: Number(obj.getState_TopLeftX() ?? 0),
					y: Number(obj.getState_TopLeftY() ?? 0),
					width: Number(obj.getState_Width()),
					height: Number(obj.getState_Height()),
					rotation: Number(obj.getState_Rotation() ?? 0),
					mirror: Boolean(obj.getState_Mirror()),
					layer,
					locked: Boolean(obj.getState_PrimitiveLock()),
					label: `${obj.getState_FileName() || id} · 彩印/位图 (${layerName})`,
				};
			}
		}
		catch {
			// Try image next
		}
	}

	try {
		const img = await eda.pcb_PrimitiveImage.get(id);
		if (img) {
			const layer = Number(img.getState_Layer());
			const layerName = layerMap[layer] || `层 ${layer}`;
			return {
				id,
				kind: 'image',
				x: Number(img.getState_X()),
				y: Number(img.getState_Y()),
				width: Number(img.getState_Width()),
				height: Number(img.getState_Height()),
				rotation: Number(img.getState_Rotation() ?? 0),
				mirror: Boolean(img.getState_HorizonMirror()),
				layer,
				locked: Boolean(img.getState_PrimitiveLock()),
				label: `矢量图 ${id} (${layerName})`,
			};
		}
	}
	catch {
		// Not found
	}

	return null;
}

interface ApplyCalibrationPayload {
	targetId?: string;
	targetKind?: ImageKind;
	targetValue: number;
	unit: DisplayUnit;
	measureBasis: MeasureBasis;
	scaleMode: ScaleMode;
	anchorMode: AnchorMode;
	lockAfterScale: boolean;
	deleteRefLine: boolean;
}

async function applyCalibration(payload: ApplyCalibrationPayload): Promise<CalibratorSnapshot> {
	const targetId = payload.targetId || session.selectedTargetId;
	if (!targetId) {
		throw new Error('请先选择要校准的图片');
	}
	if (!session.p1 || !session.p2) {
		throw new Error('请先在图片上拾取两个参考点');
	}

	const fresh = await fetchFreshImageGeometry(targetId, payload.targetKind || session.selectedTargetKind);
	if (!fresh) {
		throw new Error('画布上已找不到该图片图元，请点击「刷新」后重新选择');
	}

	await savePrefsToStorage({
		unit: payload.unit,
		measureBasis: payload.measureBasis,
		scaleMode: payload.scaleMode,
		anchorMode: payload.anchorMode,
		lockAfterScale: payload.lockAfterScale,
		deleteRefLine: payload.deleteRefLine,
	});

	const calc = calculateCalibration({
		image: fresh,
		p1: session.p1,
		p2: session.p2,
		targetValue: payload.targetValue,
		unit: payload.unit,
		measureBasis: payload.measureBasis,
		scaleMode: payload.scaleMode,
		anchorMode: payload.anchorMode,
	});

	const finalLock = payload.lockAfterScale ? true : fresh.locked;

	let groupId: string | null = null;
	if (typeof eda.pcb_Document?.beginCommandGroup === 'function') {
		try {
			const grp = await eda.pcb_Document.beginCommandGroup('PCB参考图 1:1 校准');
			groupId = grp?.groupId ?? null;
		}
		catch {
			groupId = null;
		}
	}

	try {
		if (fresh.kind === 'object') {
			if (fresh.locked) {
				await eda.pcb_PrimitiveObject.modify(fresh.id, { primitiveLock: false });
			}
			const updated = await eda.pcb_PrimitiveObject.modify(fresh.id, {
				topLeftX: calc.newX,
				topLeftY: calc.newY,
				width: calc.newWidth,
				height: calc.newHeight,
				primitiveLock: finalLock,
			});
			if (!updated) {
				throw new Error('修改位图/彩印图片失败，请检查图层是否被锁定');
			}
		}
		else {
			if (fresh.locked) {
				await eda.pcb_PrimitiveImage.modify(fresh.id, { primitiveLock: false });
			}
			const updated = await eda.pcb_PrimitiveImage.modify(fresh.id, {
				x: calc.newX,
				y: calc.newY,
				width: calc.newWidth,
				height: calc.newHeight,
				primitiveLock: finalLock,
			});
			if (!updated) {
				throw new Error('修改矢量图片失败，请检查图层是否被锁定');
			}
		}

		const verified = await fetchFreshImageGeometry(fresh.id, fresh.kind);
		if (!verified) {
			throw new Error('修改后无法重新读取图片状态');
		}

		if (payload.deleteRefLine && session.sourceLineId) {
			try {
				switch (session.sourceRefKind) {
					case 'polyline':
						await eda.pcb_PrimitivePolyline.delete([session.sourceLineId]);
						break;
					case 'arc':
						await eda.pcb_PrimitiveArc.delete([session.sourceLineId]);
						break;
					case 'dimension':
						await eda.pcb_PrimitiveDimension.delete([session.sourceLineId]);
						break;
					default:
						await eda.pcb_PrimitiveLine.delete([session.sourceLineId]);
						break;
				}
				session.sourceLineId = null;
				session.sourceRefKind = null;
			}
			catch {
				// Ignore optional reference primitive cleanup failure
			}
		}

		if (groupId && typeof eda.pcb_Document?.commitCommandGroup === 'function') {
			await eda.pcb_Document.commitCommandGroup(groupId);
		}

		session.p1 = calc.newP1;
		session.p2 = calc.newP2;
		session.pickingActive = false;
		closePickTipToast();

		const oldW = formatLength(fresh.width, payload.unit, 2);
		const oldH = formatLength(fresh.height, payload.unit, 2);
		const newW = formatLength(verified.width, payload.unit, 2);
		const newH = formatLength(verified.height, payload.unit, 2);
		const factorStr = calc.scaleX === calc.scaleY
			? `×${calc.scaleX.toFixed(4)}`
			: `×${calc.scaleX.toFixed(4)} / ×${calc.scaleY.toFixed(4)}`;

		const summary = `校准完成 (${factorStr})：${oldW}×${oldH} → ${newW}×${newH} ${payload.unit}`;
		session.lastNotice = {
			type: calc.warning ? 'warn' : 'success',
			text: calc.warning ? `${summary}（${calc.warning}）` : summary,
		};
		eda.sys_Message.showToastMessage(summary, ESYS_ToastMessageType.SUCCESS, 3);

		const images = await refreshCanvasImages(false);
		await redrawMarkers(verified);
		return syncSnapshot(images);
	}
	catch (err) {
		if (groupId && typeof eda.pcb_Document?.rollbackCommandGroup === 'function') {
			try {
				await eda.pcb_Document.rollbackCommandGroup(groupId);
			}
			catch {
				// Ignore rollback failure
			}
		}
		const message = err instanceof Error ? err.message : String(err);
		session.lastNotice = { type: 'error', text: message };
		eda.sys_Message.showToastMessage(message, ESYS_ToastMessageType.ERROR, 3);
		await syncSnapshot();
		throw err;
	}
}

async function handleAction(action: string, payload?: unknown): Promise<unknown> {
	// Any live call from the IFrame guarantees the panel is open
	session.panelOpen = true;
	if (!session.shortcutsRegistered) {
		void registerCalibratorShortcuts(false);
	}

	switch (action) {
		case 'getState': {
			const images = await refreshCanvasImages(false);
			return syncSnapshot(images);
		}
		case 'refreshImages': {
			const images = await refreshCanvasImages(true);
			return syncSnapshot(images);
		}
		case 'selectImage': {
			const data = (payload || {}) as { id?: string; selectOnCanvas?: boolean };
			if (!data.id) {
				return syncSnapshot();
			}
			return selectTargetImage(data.id, {
				selectOnCanvas: Boolean(data.selectOnCanvas),
				zoomToTarget: false,
				source: 'manual',
			});
		}
		case 'locateImage': {
			const data = (payload || {}) as { id?: string };
			const targetId = data.id || session.selectedTargetId;
			if (!targetId) {
				return syncSnapshot();
			}
			return selectTargetImage(targetId, {
				selectOnCanvas: true,
				zoomToTarget: true,
				source: 'manual',
			});
		}
		case 'syncFromCanvasSelection': {
			const data = (payload || {}) as { id?: string };
			if (!data.id) {
				return syncSnapshot();
			}
			return selectTargetImage(data.id, {
				selectOnCanvas: false,
				zoomToTarget: false,
				source: 'canvas',
			});
		}
		case 'togglePicking': {
			const data = (payload || {}) as { active?: boolean };
			return togglePicking(data.active);
		}
		case 'pickPoint': {
			const data = (payload || {}) as { mode?: 'next' | 'p1' | 'p2' };
			return (await handlePickPointShortcut(data.mode || 'next', true)) ?? (await syncSnapshot(session.cachedImages.length > 0 ? session.cachedImages : undefined));
		}
		case 'clearPoints': {
			return clearPoints();
		}
		case 'importFromSelection': {
			return importPointsFromSelection();
		}
		case 'updatePrefs': {
			const prefs = (payload || {}) as Partial<CalibratorPrefs>;
			await savePrefsToStorage(prefs);
			return syncSnapshot();
		}
		case 'applyCalibration': {
			return applyCalibration(payload as ApplyCalibrationPayload);
		}
		default:
			throw new Error(`未知操作: ${action}`);
	}
}

function isDuplicateReq(reqId?: string): boolean {
	if (!reqId) {
		return false;
	}
	if (session.handledReqIds.has(reqId)) {
		return true;
	}
	session.handledReqIds.add(reqId);
	if (session.handledReqIds.size > 60) {
		const oldest = session.handledReqIds.values().next().value;
		if (oldest) {
			session.handledReqIds.delete(oldest);
		}
	}
	return false;
}

function ensureBusHandlers(): void {
	if (session.busInitialized) {
		return;
	}
	session.busInitialized = true;

	try {
		eda.sys_MessageBus.rpcService(TOPIC_RPC, async (req: { reqId?: string; action: string; payload?: unknown }) => {
			if (isDuplicateReq(req?.reqId)) {
				return { ok: true, data: await syncSnapshot(session.cachedImages.length > 0 ? session.cachedImages : undefined) };
			}
			try {
				const data = await handleAction(req.action, req.payload);
				return { ok: true, data };
			}
			catch (err) {
				return { ok: false, error: err instanceof Error ? err.message : String(err) };
			}
		});
	}
	catch {
		// Ignore if RPC service registration throws
	}

	try {
		eda.sys_MessageBus.subscribe(TOPIC_CMD, async (msg: { reqId?: string; action: string; payload?: unknown }) => {
			if (isDuplicateReq(msg?.reqId)) {
				return;
			}
			try {
				const data = await handleAction(msg.action, msg.payload);
				if (msg.reqId) {
					eda.sys_MessageBus.publish(TOPIC_REPLY, { reqId: msg.reqId, ok: true, data });
				}
			}
			catch (err) {
				if (msg.reqId) {
					eda.sys_MessageBus.publish(TOPIC_REPLY, {
						reqId: msg.reqId,
						ok: false,
						error: err instanceof Error ? err.message : String(err),
					});
				}
			}
		});
	}
	catch {
		// Ignore if subscribe throws
	}
}

async function cleanupSession(): Promise<void> {
	session.panelOpen = false;
	session.pickingActive = false;
	closePickTipToast();
	await clearMarkers();
	unregisterCanvasSelectListener();
	await unregisterCalibratorShortcuts();
}
