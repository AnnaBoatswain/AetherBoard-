(() => {
    'use strict';

    // --------------------------------------------------------------
    // 1. DOM refs
    // --------------------------------------------------------------
    const canvas = document.getElementById('canvas');
    const ctx = canvas.getContext('2d');
    const stickyLayer = document.getElementById('sticky-layer');

    const authOverlay = document.getElementById('auth-overlay');
    const authName = document.getElementById('auth-name');
    const authRoom = document.getElementById('auth-room');
    const authBtn = document.getElementById('auth-btn');
    const authError = document.getElementById('auth-error');

    const roomDisplay = document.getElementById('room-display');
    const userNameDisplay = document.getElementById('user-name-display');
    const userAvatar = document.getElementById('user-avatar');
    const onlineCount = document.getElementById('online-count');

    const toolDraw = document.getElementById('tool-draw');
    const toolSticky = document.getElementById('tool-sticky');
    const toolSelect = document.getElementById('tool-select');
    const toolEraser = document.getElementById('tool-eraser'); // новая кнопка
    const drawColor = document.getElementById('draw-color');
    const drawSize = document.getElementById('draw-size');
    const sizeDisplay = document.getElementById('size-display');
    const btnUndo = document.getElementById('btn-undo');
    const btnRedo = document.getElementById('btn-redo');
    const btnClear = document.getElementById('btn-clear');
    const btnExport = document.getElementById('btn-export');
    const statusDot = document.getElementById('status-dot');
    const statusText = document.getElementById('status-text');

    // --------------------------------------------------------------
    // 2. State
    // --------------------------------------------------------------
    const state = {
        userName: '',
        roomId: '',
        userId: '',
        currentTool: 'draw', // 'draw' | 'sticky' | 'select' | 'eraser'
        color: '#6c5ce7',
        size: 4,
        paths: [],
        undonePaths: [],
        currentPath: null,
        stickyNotes: [],
        isSyncing: false,
        onlineUsers: 1,
        isConnected: true,
        draggingNote: null,
        dragOffsetX: 0,
        dragOffsetY: 0,
    };

    // --------------------------------------------------------------
    // 3. Canvas sizing & scaling
    // --------------------------------------------------------------
    let canvasWidth = 0;
    let canvasHeight = 0;
    let scaleX = 1;
    let scaleY = 1;

    function resizeCanvas() {
        const rect = canvas.parentElement.getBoundingClientRect();
        const dpr = window.devicePixelRatio || 1;
        canvasWidth = rect.width;
        canvasHeight = rect.height;
        canvas.width = canvasWidth * dpr;
        canvas.height = canvasHeight * dpr;
        canvas.style.width = canvasWidth + 'px';
        canvas.style.height = canvasHeight + 'px';
        scaleX = canvas.width / canvasWidth;
        scaleY = canvas.height / canvasHeight;
        ctx.scale(scaleX, scaleY);
        renderAll();
    }

    // --------------------------------------------------------------
    // 4. Rendering
    // --------------------------------------------------------------
    function renderAll() {
        ctx.clearRect(0, 0, canvasWidth, canvasHeight);
        for (const path of state.paths) {
            drawPath(ctx, path);
        }
        if (state.currentPath) {
            drawPath(ctx, state.currentPath);
        }
    }

    function drawPath(context, path) {
        if (!path || path.points.length < 2) return;
        context.beginPath();
        context.lineCap = 'round';
        context.lineJoin = 'round';
        context.strokeStyle = path.color;
        context.lineWidth = path.size;
        context.moveTo(path.points[0].x, path.points[0].y);
        for (let i = 1; i < path.points.length; i++) {
            context.lineTo(path.points[i].x, path.points[i].y);
        }
        context.stroke();
    }

    // --------------------------------------------------------------
    // 5. Sticky Notes (DOM)
    // --------------------------------------------------------------
    function renderStickyNotes() {
        stickyLayer.querySelectorAll('.sticky-note').forEach(el => el.remove());
        for (const note of state.stickyNotes) {
            const el = createStickyNoteElement(note);
            stickyLayer.appendChild(el);
        }
    }

    function createStickyNoteElement(note) {
        const el = document.createElement('div');
        el.className = 'sticky-note';
        el.dataset.id = note.id;
        el.style.left = note.x + 'px';
        el.style.top = note.y + 'px';
        el.style.background = note.color || '#fef9c3';

        const del = document.createElement('button');
        del.className = 'note-delete';
        del.textContent = '✕';
        del.title = 'Удалить';
        del.addEventListener('mousedown', (e) => { e.stopPropagation(); });
        del.addEventListener('touchstart', (e) => { e.stopPropagation(); });
        del.addEventListener('click', (e) => {
            e.stopPropagation();
            deleteStickyNote(note.id);
        });
        el.appendChild(del);

        const textarea = document.createElement('div');
        textarea.className = 'note-text';
        textarea.contentEditable = true;
        textarea.textContent = note.text || ' ';
        textarea.addEventListener('input', () => {
            note.text = textarea.textContent;
            broadcastAction({ type: 'updateNote', note });
        });
        textarea.addEventListener('mousedown', (e) => e.stopPropagation());
        textarea.addEventListener('touchstart', (e) => e.stopPropagation());
        el.appendChild(textarea);

        el.addEventListener('mousedown', (e) => startDragNote(e, note.id));
        el.addEventListener('touchstart', (e) => startDragNote(e, note.id), { passive: false });

        return el;
    }

    function getNoteElement(id) {
        return stickyLayer.querySelector(`.sticky-note[data-id="${id}"]`);
    }

    // --------------------------------------------------------------
    // 6. Sticky Note CRUD
    // --------------------------------------------------------------
    function addStickyNote(x, y, text, color) {
        const id = 'note_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
        const note = { id, x, y, text: text || ' ', color: color || '#fef9c3' };
        state.stickyNotes.push(note);
        renderStickyNotes();
        broadcastAction({ type: 'addNote', note });
        return note;
    }

    function deleteStickyNote(id) {
        state.stickyNotes = state.stickyNotes.filter(n => n.id !== id);
        const el = getNoteElement(id);
        if (el) el.remove();
        broadcastAction({ type: 'deleteNote', id });
    }

    function updateStickyNote(note) {
        const existing = state.stickyNotes.find(n => n.id === note.id);
        if (existing) {
            existing.x = note.x;
            existing.y = note.y;
            existing.text = note.text;
            existing.color = note.color;
            const el = getNoteElement(note.id);
            if (el) {
                el.style.left = note.x + 'px';
                el.style.top = note.y + 'px';
                el.style.background = note.color || '#fef9c3';
                const textEl = el.querySelector('.note-text');
                if (textEl && textEl.textContent !== note.text) {
                    textEl.textContent = note.text || ' ';
                }
            }
        }
    }

    // --------------------------------------------------------------
    // 7. Drag logic for sticky notes
    // --------------------------------------------------------------
    function startDragNote(e, noteId) {
        if (state.currentTool !== 'select') return;
        const note = state.stickyNotes.find(n => n.id === noteId);
        if (!note) return;
        const el = getNoteElement(noteId);
        if (!el) return;

        const clientX = e.type === 'touchstart' ? e.touches[0].clientX : e.clientX;
        const clientY = e.type === 'touchstart' ? e.touches[0].clientY : e.clientY;

        const rect = el.getBoundingClientRect();
        const wrapRect = stickyLayer.getBoundingClientRect();
        state.draggingNote = noteId;
        state.dragOffsetX = clientX - rect.left;
        state.dragOffsetY = clientY - rect.top;
        el.classList.add('dragging');

        const onMove = (ev) => {
            ev.preventDefault();
            const cx = ev.type === 'touchmove' ? ev.touches[0].clientX : ev.clientX;
            const cy = ev.type === 'touchmove' ? ev.touches[0].clientY : ev.clientY;
            const newX = cx - wrapRect.left - state.dragOffsetX;
            const newY = cy - wrapRect.top - state.dragOffsetY;
            const clampedX = Math.max(0, Math.min(wrapRect.width - 60, newX));
            const clampedY = Math.max(0, Math.min(wrapRect.height - 40, newY));
            note.x = clampedX;
            note.y = clampedY;
            el.style.left = clampedX + 'px';
            el.style.top = clampedY + 'px';
        };

        const onEnd = () => {
            el.classList.remove('dragging');
            state.draggingNote = null;
            if (note) {
                broadcastAction({ type: 'updateNote', note });
            }
            document.removeEventListener('mousemove', onMove);
            document.removeEventListener('mouseup', onEnd);
            document.removeEventListener('touchmove', onMove);
            document.removeEventListener('touchend', onEnd);
        };

        document.addEventListener('mousemove', onMove);
        document.addEventListener('mouseup', onEnd);
        document.addEventListener('touchmove', onMove, { passive: false });
        document.addEventListener('touchend', onEnd);

        if (e.type === 'touchstart') {
            e.preventDefault();
        }
    }

    // --------------------------------------------------------------
    // 8. Drawing (Canvas) – теперь с учётом ластика
    // --------------------------------------------------------------
    let isDrawing = false;

    // Возвращает цвет в зависимости от текущего инструмента
    function getDrawingColor() {
        if (state.currentTool === 'eraser') {
            return '#ffffff'; // ластик рисует белым
        }
        return state.color;
    }

    function getCanvasCoords(clientX, clientY) {
        const rect = canvas.getBoundingClientRect();
        const x = (clientX - rect.left);
        const y = (clientY - rect.top);
        return { x: Math.max(0, Math.min(canvasWidth, x)), y: Math.max(0, Math.min(canvasHeight, y)) };
    }

    function startDraw(clientX, clientY) {
        // Разрешаем рисование только для draw и eraser
        if (state.currentTool !== 'draw' && state.currentTool !== 'eraser') return;
        const pos = getCanvasCoords(clientX, clientY);
        state.currentPath = {
            color: getDrawingColor(),
            size: state.size,
            points: [{ x: pos.x, y: pos.y }]
        };
        isDrawing = true;
    }

    function moveDraw(clientX, clientY) {
        if (!isDrawing || !state.currentPath) return;
        const pos = getCanvasCoords(clientX, clientY);
        state.currentPath.points.push({ x: pos.x, y: pos.y });
        renderAll();
    }

    function endDraw() {
        if (isDrawing && state.currentPath && state.currentPath.points.length > 1) {
            const path = { ...state.currentPath, points: [...state.currentPath.points] };
            state.paths.push(path);
            state.undonePaths = [];
            broadcastAction({ type: 'drawPath', path });
        }
        state.currentPath = null;
        isDrawing = false;
        renderAll();
    }

    // --------------------------------------------------------------
    // 9. Tools & UI – теперь с ластиком
    // --------------------------------------------------------------
    function setTool(tool) {
        state.currentTool = tool;
        // Сброс активных кнопок
        [toolDraw, toolSticky, toolSelect, toolEraser].forEach(btn => btn.classList.remove('active'));
        if (tool === 'draw') toolDraw.classList.add('active');
        else if (tool === 'sticky') toolSticky.classList.add('active');
        else if (tool === 'select') toolSelect.classList.add('active');
        else if (tool === 'eraser') toolEraser.classList.add('active');

        // Курсор
        if (tool === 'draw' || tool === 'eraser') {
            canvas.style.cursor = 'crosshair';
        } else if (tool === 'sticky') {
            canvas.style.cursor = 'cell';
        } else {
            canvas.style.cursor = 'default';
        }
    }

    // --------------------------------------------------------------
    // 10. Undo / Redo / Clear
    // --------------------------------------------------------------
    function undo() {
        if (state.paths.length === 0) return;
        const last = state.paths.pop();
        state.undonePaths.push(last);
        renderAll();
        broadcastAction({ type: 'undo', path: last });
    }

    function redo() {
        if (state.undonePaths.length === 0) return;
        const path = state.undonePaths.pop();
        state.paths.push(path);
        renderAll();
        broadcastAction({ type: 'redo', path });
    }

    function clearCanvas() {
        if (state.paths.length === 0 && state.stickyNotes.length === 0) return;
        if (!confirm('Очистить всю доску?')) return;
        state.paths = [];
        state.undonePaths = [];
        state.stickyNotes = [];
        renderAll();
        renderStickyNotes();
        broadcastAction({ type: 'clearAll' });
    }

    // --------------------------------------------------------------
    // 11. BroadcastChannel Sync (simulated WebSocket)
    // --------------------------------------------------------------
    let channel = null;

    function initBroadcast() {
        try {
            channel = new BroadcastChannel('aetherboard_' + state.roomId);
            channel.onmessage = (e) => {
                const data = e.data;
                if (data.userId === state.userId) return;
                applyRemoteAction(data);
            };
            statusDot.className = 'dot';
            statusText.textContent = 'Соединение установлено';
        } catch (err) {
            console.warn('BroadcastChannel не поддерживается, синхронизация отключена');
            statusDot.className = 'dot offline';
            statusText.textContent = 'Синхронизация недоступна';
        }
    }

    function broadcastAction(action) {
        if (!channel) return;
        try {
            channel.postMessage({ ...action, userId: state.userId, roomId: state.roomId, timestamp: Date.now() });
        } catch (e) { /* ignore */ }
    }

    function applyRemoteAction(data) {
        if (data.roomId !== state.roomId) return;
        if (state.isSyncing) return;
        state.isSyncing = true;

        switch (data.type) {
            case 'drawPath':
                state.paths.push(data.path);
                state.undonePaths = [];
                renderAll();
                break;
            case 'undo':
                const idx = state.paths.findIndex(p => p === data.path);
                if (idx !== -1) {
                    state.paths.splice(idx, 1);
                    state.undonePaths.push(data.path);
                    renderAll();
                }
                break;
            case 'redo':
                state.paths.push(data.path);
                const ridx = state.undonePaths.findIndex(p => p === data.path);
                if (ridx !== -1) state.undonePaths.splice(ridx, 1);
                renderAll();
                break;
            case 'clearAll':
                state.paths = [];
                state.undonePaths = [];
                state.stickyNotes = [];
                renderAll();
                renderStickyNotes();
                break;
            case 'addNote':
                if (!state.stickyNotes.find(n => n.id === data.note.id)) {
                    state.stickyNotes.push(data.note);
                    renderStickyNotes();
                }
                break;
            case 'deleteNote':
                state.stickyNotes = state.stickyNotes.filter(n => n.id !== data.id);
                const el = getNoteElement(data.id);
                if (el) el.remove();
                break;
            case 'updateNote':
                updateStickyNote(data.note);
                break;
            case 'userCount':
                state.onlineUsers = data.count;
                updateOnlineCount();
                break;
        }
        state.isSyncing = false;
    }

    function updateOnlineCount() {
        onlineCount.textContent = '● ' + state.onlineUsers;
    }

    function heartbeat() {
        if (channel) {
            broadcastAction({ type: 'userCount', count: state.onlineUsers });
        }
    }

    // --------------------------------------------------------------
    // 12. Auth & Room
    // --------------------------------------------------------------
    function generateRoomId() {
        return Math.random().toString(36).slice(2, 8).toUpperCase();
    }

    function joinRoom() {
        const name = authName.value.trim() || 'Аноним';
        let room = authRoom.value.trim().toUpperCase() || generateRoomId();
        if (room.length < 2) room = generateRoomId();
        state.userName = name;
        state.roomId = room;
        state.userId = 'user_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);

        userNameDisplay.textContent = name;
        userAvatar.textContent = name.charAt(0).toUpperCase();
        roomDisplay.textContent = room;

        authOverlay.classList.add('hidden');

        resizeCanvas();
        initBroadcast();
        setTool('draw');
        renderAll();
        renderStickyNotes();
        updateOnlineCount();
        setInterval(heartbeat, 5000);
        canvas.focus();
    }

    authBtn.addEventListener('click', () => {
        const name = authName.value.trim();
        if (!name) {
            authError.textContent = 'Пожалуйста, введите ваше имя';
            return;
        }
        authError.textContent = '';
        joinRoom();
    });

    authName.addEventListener('keydown', (e) => { if (e.key === 'Enter') authBtn.click(); });
    authRoom.addEventListener('keydown', (e) => { if (e.key === 'Enter') authBtn.click(); });

    // --------------------------------------------------------------
    // 13. Canvas events (mouse + touch)
    // --------------------------------------------------------------
    function getPointerPos(e) {
        const clientX = e.type === 'touchstart' || e.type === 'touchmove' ? e.touches[0].clientX : e.clientX;
        const clientY = e.type === 'touchstart' || e.type === 'touchmove' ? e.touches[0].clientY : e.clientY;
        return { clientX, clientY };
    }

    function onPointerDown(e) {
        e.preventDefault();
        const { clientX, clientY } = getPointerPos(e);
        if (state.currentTool === 'draw' || state.currentTool === 'eraser') {
            startDraw(clientX, clientY);
        } else if (state.currentTool === 'sticky') {
            const rect = stickyLayer.getBoundingClientRect();
            const x = clientX - rect.left - 40;
            const y = clientY - rect.top - 30;
            const colors = ['#fef9c3', '#fde68a', '#fca5a5', '#a7f3d0', '#93c5fd', '#d8b4fe', '#f9a8d4'];
            const color = colors[Math.floor(Math.random() * colors.length)];
            addStickyNote(Math.max(0, x), Math.max(0, y), '✏️ Наклейка', color);
            setTool('select');
        }
    }

    function onPointerMove(e) {
        e.preventDefault();
        const { clientX, clientY } = getPointerPos(e);
        if ((state.currentTool === 'draw' || state.currentTool === 'eraser') && isDrawing) {
            moveDraw(clientX, clientY);
        }
    }

    function onPointerUp(e) {
        e.preventDefault();
        if ((state.currentTool === 'draw' || state.currentTool === 'eraser') && isDrawing) {
            endDraw();
        }
    }

    canvas.addEventListener('mousedown', onPointerDown);
    canvas.addEventListener('mousemove', onPointerMove);
    canvas.addEventListener('mouseup', onPointerUp);
    canvas.addEventListener('mouseleave', () => { if (isDrawing) endDraw(); });

    canvas.addEventListener('touchstart', onPointerDown, { passive: false });
    canvas.addEventListener('touchmove', onPointerMove, { passive: false });
    canvas.addEventListener('touchend', onPointerUp, { passive: false });
    canvas.addEventListener('touchcancel', () => { if (isDrawing) endDraw(); });

    // --------------------------------------------------------------
    // 14. Toolbar events – добавили ластик
    // --------------------------------------------------------------
    toolDraw.addEventListener('click', () => setTool('draw'));
    toolSticky.addEventListener('click', () => setTool('sticky'));
    toolSelect.addEventListener('click', () => setTool('select'));
    toolEraser.addEventListener('click', () => setTool('eraser'));

    drawColor.addEventListener('input', (e) => { state.color = e.target.value; });
    drawSize.addEventListener('input', (e) => {
        state.size = parseFloat(e.target.value);
        sizeDisplay.textContent = state.size;
    });

    btnUndo.addEventListener('click', undo);
    btnRedo.addEventListener('click', redo);
    btnClear.addEventListener('click', clearCanvas);

    btnExport.addEventListener('click', () => {
        const link = document.createElement('a');
        link.download = 'aetherboard_' + state.roomId + '.png';
        link.href = canvas.toDataURL('image/png');
        link.click();
    });

    // Keyboard shortcuts – добавили 'E' для ластика
    document.addEventListener('keydown', (e) => {
        if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
        if (e.ctrlKey && e.key === 'z') { e.preventDefault();
            undo(); return; }
        if (e.ctrlKey && e.key === 'y') { e.preventDefault();
            redo(); return; }
        if (e.key === 'd' || e.key === 'D') { setTool('draw');
            e.preventDefault(); }
        if (e.key === 's' || e.key === 'S') { setTool('sticky');
            e.preventDefault(); }
        if (e.key === 'v' || e.key === 'V') { setTool('select');
            e.preventDefault(); }
        if (e.key === 'e' || e.key === 'E') { setTool('eraser');
            e.preventDefault(); }
    });

    // --------------------------------------------------------------
    // 15. Resize
    // --------------------------------------------------------------
    window.addEventListener('resize', resizeCanvas);

    // --------------------------------------------------------------
    // 16. Init
    // --------------------------------------------------------------
    authName.value = 'Алексей';
    authRoom.value = generateRoomId();
    authOverlay.classList.remove('hidden');
    authName.focus();
    setTimeout(resizeCanvas, 100);

    console.log('✨ AetherBoard с ластиком! (BroadcastChannel для синхронизации)');
})();