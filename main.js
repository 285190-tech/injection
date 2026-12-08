(() => {
    // Prevent duplicate overlays
    if (document.getElementById('mem-scanner-ui')) {
        document.getElementById('mem-scanner-ui').remove();
    }

    // --- 1. UI Setup ---
    const ui = document.createElement('div');
    ui.id = 'mem-scanner-ui';
    Object.assign(ui.style, {
        position: 'fixed',
        top: '20px',
        right: '20px',
        width: '360px',
        maxHeight: '500px',
        backgroundColor: '#1e1e24',
        color: '#f0f0f0',
        fontFamily: 'monospace',
        fontSize: '12px',
        border: '1px solid #444',
        borderRadius: '8px',
        boxShadow: '0 8px 24px rgba(0,0,0,0.6)',
        zIndex: '999999',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden'
    });

    ui.innerHTML = `
        <div id="mem-header" style="padding: 10px; background: #2b2b36; cursor: move; display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid #444;">
            <strong style="color: #61dafb;">⚡ Live Variable Watcher</strong>
            <div>
                <button id="mem-pause" style="background:#444; color:#fff; border:none; border-radius:4px; padding:3px 8px; cursor:pointer; margin-right:4px;">Pause</button>
                <button id="mem-clear" style="background:#444; color:#fff; border:none; border-radius:4px; padding:3px 8px; cursor:pointer; margin-right:4px;">Clear</button>
                <button id="mem-close" style="background:#e05252; color:#fff; border:none; border-radius:4px; padding:3px 8px; cursor:pointer;">✕</button>
            </div>
        </div>
        <div style="padding: 8px; background: #23232c; border-bottom: 1px solid #333; display: flex; gap: 6px;">
            <input id="mem-filter" type="text" placeholder="Filter by name (e.g. cookies)..." style="flex: 1; padding: 5px; background: #141418; color: #fff; border: 1px solid #444; border-radius: 4px; outline: none;">
            <label style="display:flex; align-items:center; gap:4px; cursor:pointer; user-select:none;">
                <input id="mem-num-only" type="checkbox" checked> Numbers
            </label>
        </div>
        <div id="mem-list" style="overflow-y: auto; flex: 1; padding: 6px;"></div>
    `;
    document.body.appendChild(ui);

    // --- 2. Drag Functionality ---
    const header = document.getElementById('mem-header');
    let isDragging = false, offsetX, offsetY;
    header.onmousedown = (e) => {
        if (e.target.tagName === 'BUTTON') return;
        isDragging = true;
        offsetX = e.clientX - ui.offsetLeft;
        offsetY = e.clientY - ui.offsetTop;
    };
    document.onmousemove = (e) => {
        if (!isDragging) return;
        ui.style.left = (e.clientX - offsetX) + 'px';
        ui.style.top = (e.clientY - offsetY) + 'px';
        ui.style.right = 'auto';
    };
    document.onmouseup = () => isDragging = false;

    // --- 3. Scanner & Memory Logic ---
    const IGNORED_KEYS = new Set([
        'window', 'self', 'document', 'name', 'location', 'customElements',
        'history', 'navigation', 'locationbar', 'menubar', 'personalbar',
        'scrollbars', 'statusbar', 'toolbar', 'status', 'closed', 'frames',
        'length', 'top', 'opener', 'parent', 'frameElement', 'navigator',
        'origin', 'external', 'screen', 'innerWidth', 'innerHeight', 'scrollX',
        'pageXOffset', 'scrollY', 'pageYOffset', 'visualViewport', 'screenX',
        'screenY', 'outerWidth', 'outerHeight', 'devicePixelRatio', 'clientInformation',
        'screenLeft', 'screenTop', 'styleMedia', 'onsearch', 'isSecureContext',
        'trustedTypes', 'performance', 'onappinstalled', 'onbeforeinstallprompt',
        'crypto', 'indexedDB', 'sessionStorage', 'localStorage', 'chrome', 'caches',
        'cookieStore', 'scheduler', 'speechSynthesis', 'webkitStorageInfo', 'console'
    ]);

    let previousSnapshot = new Map();
    let changedVars = new Map(); // path -> { parent, key, val, prev, time }
    let isPaused = false;
    let isEditing = false;

    function scanObject(obj, path, visited, depth) {
        if (depth > 3 || !obj || visited.has(obj)) return;
        visited.add(obj);

        let keys;
        try {
            keys = Object.keys(obj);
        } catch (e) {
            return; // Skip cross-origin or restricted objects
        }

        for (let i = 0; i < keys.length; i++) {
            const key = keys[i];
            if (depth === 0 && (IGNORED_KEYS.has(key) || key.startsWith('on') || key.startsWith('webkit'))) continue;
            if (key === 'mem-scanner-ui') continue;

            let val;
            try {
                val = obj[key];
            } catch (e) {
                continue;
            }

            const type = typeof val;
            const currentPath = path ? `${path}.${key}` : key;

            if (type === 'number' || type === 'string' || type === 'boolean') {
                // Ignore NaN
                if (type === 'number' && Number.isNaN(val)) continue;

                if (previousSnapshot.has(currentPath)) {
                    const oldVal = previousSnapshot.get(currentPath);
                    if (oldVal !== val) {
                        changedVars.set(currentPath, {
                            parent: obj,
                            key: key,
                            val: val,
                            prev: oldVal,
                            time: Date.now()
                        });
                    }
                }
                previousSnapshot.set(currentPath, val);
            } else if (type === 'object' && val !== null) {
                // Avoid traversing DOM nodes or huge arrays
                if (val instanceof Node || val instanceof Window) continue;
                if (Array.isArray(val) && val.length > 100) continue;
                scanObject(val, currentPath, visited, depth + 1);
            }
        }
    }

    // --- 4. Render Loop ---
    const listEl = document.getElementById('mem-list');
    const filterEl = document.getElementById('mem-filter');
    const numOnlyEl = document.getElementById('mem-num-only');

    function render() {
        if (isEditing) return; // Don't overwrite DOM while user is typing

        const filterText = filterEl.value.toLowerCase();
        const numbersOnly = numOnlyEl.checked;

        // Sort by most recently changed
        const entries = Array.from(changedVars.entries())
            .filter(([path, data]) => {
                if (numbersOnly && typeof data.val !== 'number') return false;
                if (filterText && !path.toLowerCase().includes(filterText)) return false;
                return true;
            })
            .sort((a, b) => b[1].time - a[1].time)
            .slice(0, 50); // Show top 50 recent changes

        listEl.innerHTML = entries.length === 0 
            ? '<div style="color:#888; text-align:center; padding:20px;">Waiting for variables to change...<br><small>Interact with the page (e.g., click the cookie)</small></div>'
            : '';

        entries.forEach(([path, data]) => {
            const row = document.createElement('div');
            Object.assign(row.style, {
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                padding: '6px',
                borderBottom: '1px solid #2c2c35',
                gap: '8px'
            });

            const label = document.createElement('div');
            label.style.overflow = 'hidden';
            label.style.textOverflow = 'ellipsis';
            label.style.whiteSpace = 'nowrap';
            label.title = `${path} (was: ${data.prev})`;
            label.innerHTML = `<span style="color:#9cdcfe;">${path}</span><br><small style="color:#777;">was: ${String(data.prev).slice(0, 20)}</small>`;

            const input = document.createElement('input');
            input.value = data.val;
            Object.assign(input.style, {
                width: '110px',
                padding: '4px',
                background: '#141418',
                color: '#4ec9b0',
                border: '1px solid #444',
                borderRadius: '4px',
                textAlign: 'right'
            });

            input.onfocus = () => { isEditing = true; input.style.borderColor = '#61dafb'; };
            input.onblur = () => { isEditing = false; input.style.borderColor = '#444'; };
            input.onkeydown = (e) => {
                if (e.key === 'Enter') {
                    let newVal = input.value;
                    if (typeof data.val === 'number') newVal = Number(newVal);
                    else if (typeof data.val === 'boolean') newVal = (newVal.toLowerCase() === 'true');
                    
                    try {
                        data.parent[data.key] = newVal;
                        data.val = newVal;
                        previousSnapshot.set(path, newVal);
                        input.style.background = '#1e3a2f';
                        setTimeout(() => input.style.background = '#141418', 300);
                    } catch (err) {
                        alert('Cannot overwrite read-only property: ' + err.message);
                    }
                    input.blur();
                }
            };

            row.appendChild(label);
            row.appendChild(input);
            listEl.appendChild(row);
        });
    }

    // --- 5. Controls & Interval ---
    document.getElementById('mem-pause').onclick = (e) => {
        isPaused = !isPaused;
        e.target.textContent = isPaused ? 'Resume' : 'Pause';
        e.target.style.background = isPaused ? '#d97706' : '#444';
    };

    document.getElementById('mem-clear').onclick = () => {
        changedVars.clear();
        render();
    };

    filterEl.oninput = render;
    numOnlyEl.onchange = render;

    // Initial baseline scan
    scanObject(window, '', new Set(), 0);

const intervalId = setInterval(() => {
if (!isPaused && !isEditing) {
scanObject(window, '', new Set(), 0);
render();
}
}, 500);
document.getElementById('mem-close').onclick = () => {
clearInterval(intervalId);
ui.remove();
};
})();
