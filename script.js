// --- 1. Clock & Battery & Core ---
function updateClock() {
    const now = new Date();
    const options = { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' };
    const timeString = now.toLocaleTimeString('en-US', options);
    document.getElementById('clock').textContent = timeString.replace(/,/g, '');
}

async function updateBattery() {
    if ('getBattery' in navigator) {
        try {
            const battery = await navigator.getBattery();
            const updateLevel = () => {
                const level = Math.round(battery.level * 100);
                document.getElementById('battery-level').textContent = `${level}%`;
                document.getElementById('battery-indicator').style.width = `${level}%`;
            };
            updateLevel();
            battery.addEventListener('levelchange', updateLevel);
            battery.addEventListener('chargingchange', updateLevel);
        } catch (e) { console.log("Battery API not supported"); }
    }
}

updateBattery();
setInterval(updateClock, 1000);
updateClock();

// --- 2. Top Bar Links & Finder Toggle ---
document.querySelectorAll('.app-link').forEach(link => {
    link.addEventListener('click', () => {
        const url = link.getAttribute('data-url');
        const text = link.textContent.trim().toLowerCase();
        if (text === 'bookmarks') {
            toggleFinder();
            return;
        }
        if (url) navigateTo(url);
    });
});

function navigateTo(url) {
    if (url.startsWith('chrome://')) {
        if (chrome && chrome.tabs) chrome.tabs.update({ url: url });
    } else {
        window.location.href = url;
    }
}

// --- 3. Finder Logic ---
const finderWindow = document.getElementById('finder-window');
const bookmarksContainer = document.getElementById('bookmarks-container');

function toggleFinder() {
    if (!finderWindow) return;
    if (finderWindow.classList.contains('hidden')) {
        finderWindow.classList.remove('hidden');
        loadBookmarks();
    } else {
        finderWindow.classList.add('hidden');
    }
}

// Finder Controls
document.getElementById('btn-close')?.addEventListener('click', () => finderWindow.classList.add('hidden'));
document.getElementById('btn-minimize')?.addEventListener('click', () => finderWindow.classList.add('hidden'));
document.getElementById('btn-maximize')?.addEventListener('click', () => {
    if (finderWindow.style.width === '100%') {
        finderWindow.style.width = '800px';
        finderWindow.style.height = '500px';
        finderWindow.style.top = '50%';
        finderWindow.style.left = '50%';
        finderWindow.style.transform = 'translate(-50%, -50%)';
        finderWindow.style.borderRadius = '12px';
    } else {
        finderWindow.style.width = '100%';
        finderWindow.style.height = 'calc(100% - 32px)';
        finderWindow.style.top = '32px';
        finderWindow.style.left = '0';
        finderWindow.style.transform = 'none';
        finderWindow.style.borderRadius = '0';
    }
});

function loadBookmarks() {
    if (!bookmarksContainer) return;
    bookmarksContainer.innerHTML = '';
    if (chrome && chrome.bookmarks) {
        chrome.bookmarks.getTree((tree) => {
            if (tree[0].children) traverseBookmarks(tree[0].children);
        });
    } else {
        bookmarksContainer.innerHTML = '<div style="color:white; text-align:center;">Bookmarks permission missing.</div>';
    }
}

function traverseBookmarks(nodes) {
    nodes.forEach(node => {
        if (node.children) {
            createBookmarkItem(node, true);
            traverseBookmarks(node.children);
        } else {
            createBookmarkItem(node, false);
        }
    });
}

function createBookmarkItem(node, isFolder) {
    if (!node.title) return;
    const item = document.createElement('div');
    item.className = 'bookmark-item';

    const icon = document.createElement('div');
    icon.className = 'bookmark-icon';

    if (isFolder) {
        icon.textContent = '📁';
    } else {
        if (node.url && chrome.runtime?.id) {
            const img = document.createElement('img');
            img.src = `chrome-extension://${chrome.runtime.id}/_favicon/?pageUrl=${encodeURIComponent(node.url)}&size=32`;
            img.style.width = '32px'; img.style.height = '32px';
            img.onerror = () => { icon.textContent = '🌐'; img.remove(); };
            icon.appendChild(img);
        } else { icon.textContent = '🌐'; }
    }

    const label = document.createElement('div');
    label.className = 'bookmark-label';
    label.textContent = node.title.length > 20 ? node.title.substring(0, 20) + '...' : node.title;

    item.appendChild(icon);
    item.appendChild(label);

    if (!isFolder) {
        item.addEventListener('click', () => navigateTo(node.url));
        item.title = node.url;
    } else {
        item.style.opacity = '0.7';
    }
    bookmarksContainer.appendChild(item);
}


// --- 4a. Spotlight Logic ---
const spotlightOverlay = document.getElementById('spotlight-overlay');
const spotlightInput = document.getElementById('spotlight-input');
const spotlightResults = document.getElementById('spotlight-results');
let spotlightSelectionIndex = 0;
let spotlightMatches = [];

function toggleSpotlight() {
    if (spotlightOverlay.classList.contains('hidden')) {
        spotlightOverlay.classList.remove('hidden');
        spotlightInput.value = '';
        renderSpotlightResults('');
        setTimeout(() => spotlightInput.focus(), 50);
    } else {
        spotlightOverlay.classList.add('hidden');
    }
}

// Spotlight Input Listener
spotlightInput?.addEventListener('input', (e) => {
    renderSpotlightResults(e.target.value);
});

// Spotlight Keyboard Navigation
spotlightInput?.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
        e.preventDefault();
        spotlightSelectionIndex = Math.min(spotlightSelectionIndex + 1, spotlightMatches.length - 1);
        renderSpotlightUI();
    } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        spotlightSelectionIndex = Math.max(spotlightSelectionIndex - 1, 0);
        renderSpotlightUI();
    } else if (e.key === 'Enter') {
        e.preventDefault();
        executeSpotlightAction(spotlightMatches[spotlightSelectionIndex]);
    }
});

function renderSpotlightResults(query) {
    if (!query) {
        spotlightResults.classList.add('hidden');
        spotlightMatches = [];
        return;
    }

    spotlightMatches = [];

    // 1. Math Check
    const mathRegex = /^[\d\.\s\+\-\*\/\(\)]+$/;
    // Basic check: must contain at least one operator/number and not just whitespace
    if (mathRegex.test(query) && /[\d]/.test(query) && /[\+\-\*\/]/.test(query)) {
        try {
            // Function constructor is safer than eval for simple math, scope-wise
            // But still risky if user inputs code. For a local extension, relatively consistent.
            // Replace visual x with * if needed
            const result = new Function(`return ${query}`)();
            if (result !== undefined && !isNaN(result)) {
                spotlightMatches.push({
                    type: 'math',
                    title: `= ${result}`,
                    subtitle: 'Calculation',
                    action: () => {
                        navigator.clipboard.writeText(result.toString());
                        toggleSpotlight();
                    }
                });
            }
        } catch (e) { /* ignore invalid math */ }
    }

    // 2. Apps Search
    const apps = getApps();
    const foundApps = apps.filter(app => app.name.toLowerCase().includes(query.toLowerCase()));
    spotlightMatches.push(...foundApps.map(app => ({
        type: 'app',
        title: app.name,
        subtitle: 'Application',
        icon: app.icon, // Would need styling support for image icons in results
        action: () => {
            navigateTo(app.url);
            toggleSpotlight();
        }
    })));

    // 3. Google Search Fallback
    spotlightMatches.push({
        type: 'search',
        title: `Search Google for "${query}"`,
        subtitle: 'Web Search',
        action: () => {
            window.location.href = `https://www.google.com/search?q=${encodeURIComponent(query)}`;
            toggleSpotlight();
        }
    });

    spotlightSelectionIndex = 0;
    renderSpotlightUI();
    spotlightResults.classList.remove('hidden');
}

function renderSpotlightUI() {
    spotlightResults.innerHTML = '';
    spotlightMatches.slice(0, 5).forEach((match, index) => {
        const item = document.createElement('div');
        item.className = `result-item ${index === spotlightSelectionIndex ? 'selected' : ''}`;

        const iconDiv = document.createElement('div');
        iconDiv.className = 'result-icon';

        if (match.type === 'math') {
            iconDiv.textContent = '🧮';
        } else if (match.type === 'app') {
            iconDiv.textContent = '📱'; // Placeholder for app icon
        } else {
            iconDiv.textContent = '🔍';
        }

        const textDiv = document.createElement('div');
        textDiv.className = 'result-text';
        textDiv.textContent = match.title;

        const subtextDiv = document.createElement('div');
        subtextDiv.className = 'result-subtext';
        subtextDiv.textContent = match.subtitle;

        item.appendChild(iconDiv);
        item.appendChild(textDiv);
        item.appendChild(subtextDiv);

        item.addEventListener('click', () => match.action());

        spotlightResults.appendChild(item);
    });
}

function executeSpotlightAction(match) {
    if (match && match.action) {
        match.action();
    }
}


// Close Spotlight on Click Outside
spotlightOverlay?.addEventListener('click', (e) => {
    if (e.target === spotlightOverlay) toggleSpotlight();
});


// --- 4b. Theme Toggle ---
function toggleTheme() {
    document.body.classList.toggle('light-mode');
    const isLight = document.body.classList.contains('light-mode');
    localStorage.setItem('macOS_theme', isLight ? 'light' : 'dark');
}

// Initialize Theme
const savedTheme = localStorage.getItem('macOS_theme');
if (savedTheme === 'light') {
    document.body.classList.add('light-mode');
}


// --- 4c. Dock Links (Generic) ---
document.querySelectorAll('.dock-item[data-url]').forEach(item => {
    item.addEventListener('click', () => {
        const url = item.getAttribute('data-url');
        if (url) navigateTo(url);
    });
});

// Event Listeners for functional Dock items
document.getElementById('dock-finder')?.addEventListener('click', toggleFinder);
document.getElementById('dock-launchpad')?.addEventListener('click', toggleLaunchpad);
document.getElementById('dock-spotlight')?.addEventListener('click', toggleSpotlight);
document.getElementById('dock-theme')?.addEventListener('click', toggleTheme);


// Search Bar Logic
const desktopSearchInput = document.getElementById('desktop-search-input');
desktopSearchInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
        const query = desktopSearchInput.value;
        if (query) {
            window.location.href = `https://www.google.com/search?q=${encodeURIComponent(query)}`;
        }
    }
});

// --- 5. Launchpad Logic (New) ---
const launchpadOverlay = document.getElementById('launchpad-overlay');
const launchpadAppsContainer = document.getElementById('launchpad-apps');
const appModal = document.getElementById('app-modal');
const appForm = document.getElementById('app-form');
const contextMenu = document.getElementById('context-menu');
let contextAppId = null; // ID of app currently right-clicked

// Dock Icon Toggle
document.querySelectorAll('.dock-item').forEach(item => {
    // Basic heuristic: check icon class to find Launchpad
    if (item.querySelector('.icon.launchpad')) {
        item.addEventListener('click', toggleLaunchpad);
    }
});

function toggleLaunchpad() {
    if (launchpadOverlay.classList.contains('hidden')) {
        launchpadOverlay.classList.remove('hidden');
        renderLaunchpad();
        // Focus search
        setTimeout(() => document.getElementById('launchpad-search-input')?.focus(), 100);
    } else {
        launchpadOverlay.classList.add('hidden');
    }
}

// Search Listener
document.getElementById('launchpad-search-input')?.addEventListener('input', (e) => {
    renderLaunchpad(e.target.value);
});

// Click background to close
launchpadOverlay.addEventListener('click', (e) => {
    if (e.target === launchpadOverlay ||
        e.target.classList.contains('launchpad-content') ||
        e.target.classList.contains('apps-grid')) {
        toggleLaunchpad();
    }
});

// Close checks (Escape key)
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
        if (!appModal.classList.contains('hidden')) {
            closeAppModal();
        } else if (!launchpadOverlay.classList.contains('hidden')) {
            launchpadOverlay.classList.add('hidden');
        } else if (!spotlightOverlay.classList.contains('hidden')) {
            toggleSpotlight();
        } else if (!settingsWindow.classList.contains('hidden')) {
            settingsWindow.classList.add('hidden');
        }
        hideContextMenu();
    }
});

// Click outside context menu to close
document.addEventListener('click', (e) => {
    if (!contextMenu.contains(e.target)) hideContextMenu();
});

// -- App Data Management --
// -- App Data Management --
function getApps() {
    const defaultApps = [
        { id: '1', name: 'Safari', url: 'https://www.google.com', icon: 'https://upload.wikimedia.org/wikipedia/commons/5/52/Safari_browser_logo.svg' },
        { id: '2', name: 'YouTube', url: 'https://www.youtube.com', icon: 'https://upload.wikimedia.org/wikipedia/commons/0/09/YouTube_full-color_icon_%282017%29.svg' },
        { id: '3', name: 'GitHub', url: 'https://github.com', icon: 'https://github.githubassets.com/images/modules/logos_page/GitHub-Mark.png' },
        { id: '4', name: 'Gmail', url: 'https://mail.google.com', icon: 'https://upload.wikimedia.org/wikipedia/commons/7/7e/Gmail_icon_%282020%29.svg' },
        { id: '5', name: 'Drive', url: 'https://drive.google.com', icon: 'https://upload.wikimedia.org/wikipedia/commons/1/12/Google_Drive_icon_%282020%29.svg' },
        { id: '6', name: 'Maps', url: 'https://maps.google.com', icon: 'https://upload.wikimedia.org/wikipedia/commons/a/aa/Google_Maps_icon_%282020%29.svg' },
        { id: '7', name: 'Spotify', url: 'https://open.spotify.com', icon: 'https://upload.wikimedia.org/wikipedia/commons/1/19/Spotify_logo_without_text.svg' },
        { id: '8', name: 'Netflix', url: 'https://www.netflix.com', icon: 'https://upload.wikimedia.org/wikipedia/commons/0/08/Netflix_2015_logo.svg' },
        { id: '9', name: 'Discord', url: 'https://discord.com/app', icon: 'https://img.icons8.com/?size=100&id=BwuIx6nQobRm&format=png&color=000000' },
        { id: '10', name: 'Reddit', url: 'https://www.reddit.com', icon: 'https://www.redditstatic.com/desktop2x/img/favicon/android-icon-192x192.png' },
        { id: '11', name: 'Twitter / X', url: 'https://twitter.com', icon: 'https://upload.wikimedia.org/wikipedia/commons/c/ce/X_logo_2023.svg' },
        { id: '12', name: 'Instagram', url: 'https://www.instagram.com', icon: 'https://upload.wikimedia.org/wikipedia/commons/e/e7/Instagram_logo_2016.svg' },
        { id: '13', name: 'ChatGPT', url: 'https://chat.openai.com', icon: 'https://upload.wikimedia.org/wikipedia/commons/0/04/ChatGPT_logo.svg' },
        { id: '14', name: 'Amazon', url: 'https://amazon.com', icon: 'https://upload.wikimedia.org/wikipedia/commons/4/4a/Amazon_icon.svg' },
        { id: '15', name: 'Notion', url: 'https://www.notion.so', icon: 'https://upload.wikimedia.org/wikipedia/commons/4/45/Notion_app_logo.png' }
    ];

    let stored = localStorage.getItem('macOS_apps');
    let apps = stored ? JSON.parse(stored) : defaultApps;

    // Auto-migrate if we have very few apps (likely old default)
    if (apps.length <= 3) {
        apps = defaultApps;
        saveApps(apps);
    }

    return apps;
}

function saveApps(apps) {
    localStorage.setItem('macOS_apps', JSON.stringify(apps));
    renderLaunchpad();
}

// -- Render --
function renderLaunchpad(searchTerm = '') {
    launchpadAppsContainer.innerHTML = '';
    const apps = getApps();

    const lowerTerm = searchTerm.toLowerCase();
    const filteredApps = apps.filter(app => app.name.toLowerCase().includes(lowerTerm));

    filteredApps.forEach(app => {
        const item = document.createElement('div');
        item.className = 'app-item';
        item.dataset.id = app.id;

        const icon = document.createElement('div');
        icon.className = 'app-icon-img';

        if (app.icon) {
            icon.style.backgroundImage = `url('${app.icon}')`;
        } else {
            icon.style.background = 'linear-gradient(135deg, #667eea, #764ba2)';
            icon.innerHTML = `<span style="display:flex;justify-content:center;align-items:center;height:100%;font-size:24px;color:white;">${app.name[0]}</span>`;
        }

        const name = document.createElement('span');
        name.className = 'app-name';
        name.textContent = app.name;

        item.appendChild(icon);
        item.appendChild(name);

        // Click -> Open
        item.addEventListener('click', () => {
            navigateTo(app.url);
            toggleLaunchpad(); // Close on launch
        });

        // Right Click -> Context Menu
        item.addEventListener('contextmenu', (e) => {
            e.preventDefault();
            showContextMenu(e.pageX, e.pageY, app.id);
        });

        launchpadAppsContainer.appendChild(item);
    });
}

// -- Context Menu --
function showContextMenu(x, y, appId) {
    contextAppId = appId;
    contextMenu.style.left = `${x}px`;
    contextMenu.style.top = `${y}px`;
    contextMenu.classList.remove('hidden');
}

function hideContextMenu() {
    contextMenu.classList.add('hidden');
    contextAppId = null;
}

document.getElementById('ctx-edit').addEventListener('click', () => {
    if (contextAppId) openAppModal(contextAppId);
    hideContextMenu();
});

document.getElementById('ctx-delete').addEventListener('click', () => {
    if (contextAppId) {
        if (confirm('Delete this app?')) {
            const apps = getApps().filter(a => a.id !== contextAppId);
            saveApps(apps);
        }
    }
    hideContextMenu();
});

// -- Modal (Add/Edit) --
document.getElementById('btn-add-app').addEventListener('click', () => openAppModal());
document.getElementById('btn-cancel-modal').addEventListener('click', closeAppModal);

appForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const id = document.getElementById('app-id').value;
    const name = document.getElementById('app-name').value;
    const url = document.getElementById('app-url').value;
    const icon = document.getElementById('app-icon').value;

    let apps = getApps();

    if (id) {
        // Update
        const index = apps.findIndex(a => a.id === id);
        if (index !== -1) {
            apps[index] = { id, name, url, icon };
        }
    } else {
        // Create
        const newApp = {
            id: Date.now().toString(),
            name,
            url,
            icon
        };
        apps.push(newApp);
    }

    saveApps(apps);
    closeAppModal();
});

function openAppModal(editId = null) {
    appModal.classList.remove('hidden');
    document.getElementById('modal-title').textContent = editId ? 'Edit Application' : 'Add Application';

    if (editId) {
        const app = getApps().find(a => a.id === editId);
        if (app) {
            document.getElementById('app-id').value = app.id;
            document.getElementById('app-name').value = app.name;
            document.getElementById('app-url').value = app.url;
            document.getElementById('app-icon').value = app.icon || '';
        }
    } else {
        appForm.reset();
        document.getElementById('app-id').value = '';
    }
}

function closeAppModal() {
    appModal.classList.add('hidden');
}

// --- 5. Dock Magnification (New) ---
const dock = document.querySelector('.dock');
const dockItems = document.querySelectorAll('.dock-item');
const baseSize = 50; // px
const maxScale = 1.6;
const range = 150; // px (distance of influence)

if (dock) {
    dock.addEventListener('mousemove', (e) => {
        // Use requestAnimationFrame for smoothness if needed, 
        // but direct update is often responsive enough for this simpler logic.
        // For hyper-optimization we can wrap in rAF.
        requestAnimationFrame(() => updateDock(e.clientX));
    });

    dock.addEventListener('mouseleave', () => {
        requestAnimationFrame(() => resetDock());
    });
}

function updateDock(mouseX) {
    // Dock rect is stable if we only use transform (layout doesn't change)
    const dockRect = dock.getBoundingClientRect();

    dockItems.forEach(item => {
        // Use offsetLeft for stable calculation (relative to dock)
        // item.offsetWidth should be stable (base size) if we don't change width
        const itemCenter = dockRect.left + item.offsetLeft + item.offsetWidth / 2;

        const dist = Math.abs(mouseX - itemCenter);

        let scale = 1;
        if (dist < range) {
            const val = (1 - dist / range);
            scale = 1 + (maxScale - 1) * (val * val);
        }

        // Apply scale using transform
        item.style.transform = `scale(${scale})`;

        // Optional: Adjust margin to reduce overlap visually? 
        // Changing margin causes layout shift -> instability.
        // We stick to transform only for maximum smoothness.
        // We can use translateY to align bottom if needed, but transform-origin: bottom center handles it.
    });
}

function resetDock() {
    dockItems.forEach(item => {
        item.style.transform = 'scale(1)';
    });
}

// --- 6. Settings App Logic ---
const settingsWindow = document.getElementById('settings-window');
const closeSettingsBtn = document.getElementById('btn-close-settings');
const topSettingsToggle = document.getElementById('top-settings-toggle');

function toggleSettings() {
    if (settingsWindow.classList.contains('hidden')) {
        settingsWindow.classList.remove('hidden');
    } else {
        settingsWindow.classList.add('hidden');
    }
}

topSettingsToggle?.addEventListener('click', toggleSettings);
closeSettingsBtn?.addEventListener('click', () => settingsWindow.classList.add('hidden'));

// Settings Navigation
const sidebarItems = document.querySelectorAll('.window-sidebar .sidebar-item');
const settingsSections = document.querySelectorAll('.settings-section');
const settingsTitle = document.getElementById('settings-title');

sidebarItems.forEach(item => {
    item.addEventListener('click', () => {
        // Active State
        sidebarItems.forEach(i => i.classList.remove('active'));
        item.classList.add('active');

        // Show Section
        const sectionId = item.dataset.section;
        settingsSections.forEach(sec => sec.classList.add('hidden'));

        if (sectionId === 'profile') {
            // Check auth
            const currentUser = localStorage.getItem('macOS_user');
            if (currentUser) {
                document.getElementById('settings-section-profile').classList.remove('hidden');
            } else {
                document.getElementById('settings-section-auth').classList.remove('hidden');
            }
        } else {
            document.getElementById(`settings-section-${sectionId}`)?.classList.remove('hidden');
        }

        // Update Title
        if (settingsTitle) settingsTitle.textContent = item.textContent;
    });
});

// Profile Logic & Persistence
const profileForm = document.getElementById('profile-form');
const profileNameInput = document.getElementById('profile-name');
const profileProfessionInput = document.getElementById('profile-profession');
const profileBioInput = document.getElementById('profile-bio');
const profileAvatarInput = document.getElementById('profile-avatar-url');
const profileAvatarPreview = document.getElementById('profile-avatar-preview');
const displayName = document.getElementById('display-name');
const displayBio = document.getElementById('display-bio');
const displayProfession = document.getElementById('display-profession');

// Auth UI Elements
const loginForm = document.getElementById('login-form');
const signupForm = document.getElementById('signup-form');
const tabLogin = document.getElementById('tab-login');
const tabSignup = document.getElementById('tab-signup');
const sectionAuth = document.getElementById('settings-section-auth');
const sectionProfile = document.getElementById('settings-section-profile');

// API Config
const API_BASE_URL = 'http://127.0.0.1:5001/api';

// --- Auth Tabs ---
tabLogin?.addEventListener('click', () => {
    tabLogin.classList.add('active');
    tabSignup.classList.remove('active');
    loginForm.classList.remove('hidden');
    signupForm.classList.add('hidden');
});

tabSignup?.addEventListener('click', () => {
    tabSignup.classList.add('active');
    tabLogin.classList.remove('active');
    signupForm.classList.remove('hidden');
    loginForm.classList.add('hidden');
});

// --- Login ---
loginForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = document.getElementById('login-name').value;
    const password = document.getElementById('login-password').value;

    try {
        const res = await fetch(`${API_BASE_URL}/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name, password })
        });
        const data = await res.json();
        if (res.ok) {
            loginUser(data.user);
        } else {
            alert(data.error || 'Login failed');
        }
    } catch (err) {
        console.error(err);
        alert('Server connection failed');
    }
});

// --- Signup ---
signupForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = document.getElementById('signup-name').value;
    const profession = document.getElementById('signup-profession').value;
    const avatar = document.getElementById('signup-avatar').value;
    const password = document.getElementById('signup-password').value;

    try {
        const res = await fetch(`${API_BASE_URL}/signup`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name, profession, avatar, password })
        });
        const data = await res.json();
        if (res.ok) {
            loginUser(data.user);
        } else {
            alert(data.error || 'Signup failed');
        }
    } catch (err) {
        console.error(err);
        alert('Server connection failed');
    }
});

function loginUser(user) {
    localStorage.setItem('macOS_user', JSON.stringify(user));
    updateProfileUI(user);
    // Switch view
    sectionAuth.classList.add('hidden');
    sectionProfile.classList.remove('hidden');
}

// --- Logout ---
document.getElementById('btn-logout')?.addEventListener('click', () => {
    localStorage.removeItem('macOS_user');
    // Clear UI
    profileNameInput.value = '';
    displayName.textContent = 'User';
    // Switch view
    sectionProfile.classList.add('hidden');
    sectionAuth.classList.remove('hidden');
});


// --- Load Profile ---
async function loadProfile() {
    // Check if logged in locally
    const storedUser = localStorage.getItem('macOS_user');
    if (storedUser) {
        const user = JSON.parse(storedUser);

        // Visual Update: Switch to Profile view
        const sectionAuth = document.getElementById('settings-section-auth');
        const sectionProfile = document.getElementById('settings-section-profile');
        if (sectionAuth && sectionProfile) {
            sectionAuth.classList.add('hidden');
            sectionProfile.classList.remove('hidden');
        }

        try {
            const res = await fetch(`${API_BASE_URL}/profile?name=${encodeURIComponent(user.name)}`);
            if (res.ok) {
                const freshUser = await res.json();
                localStorage.setItem('macOS_user', JSON.stringify(freshUser));
                updateProfileUI(freshUser);
            } else {
                console.warn("Session invalid or user not found");
                // Optional: Logout if server says invalid?
                // localStorage.removeItem('macOS_user');
            }
        } catch (e) {
            console.log('Offline or server error, using cached user');
            updateProfileUI(user);
        }
    }
}

function updateProfileUI(profile) {
    if (profile.name) {
        profileNameInput.value = profile.name;
        displayName.textContent = profile.name;
    }
    if (profile.profession) {
        if (profileProfessionInput) profileProfessionInput.value = profile.profession;
        if (displayProfession) displayProfession.textContent = profile.profession;
    }
    if (profile.bio) {
        profileBioInput.value = profile.bio;
        displayBio.textContent = profile.bio;
    }
    if (profile.avatar) {
        profileAvatarInput.value = profile.avatar;
        profileAvatarPreview.src = profile.avatar;
    }
}

// Save Profile (Update)
profileForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const user = JSON.parse(localStorage.getItem('macOS_user'));
    if (!user) return; // Should not happen if visible

    const updates = {
        name: user.name, // Identify user
        profession: profileProfessionInput.value,
        bio: profileBioInput.value,
        avatar: profileAvatarInput.value
    };

    try {
        const response = await fetch(`${API_BASE_URL}/profile`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(updates)
        });

        if (response.ok) {
            const updatedUser = await response.json();
            // Update local cache
            localStorage.setItem('macOS_user', JSON.stringify(updatedUser.user));
            updateProfileUI(updatedUser.user);

            const btn = profileForm.querySelector('button[type="submit"]');
            const originalText = btn.textContent;
            btn.textContent = 'Saved!';
            setTimeout(() => btn.textContent = originalText, 2000);
        } else {
            alert('Failed to save to backend');
        }
    } catch (e) {
        console.error("Failed to save profile", e);
        alert('Backend error');
    }
});

// Avatar Preview on Input
profileAvatarInput?.addEventListener('input', (e) => {
    if (e.target.value) profileAvatarPreview.src = e.target.value;
});

// Init
loadProfile();

// --- Todo Widget Logic ---
const todoWidget = document.getElementById('todo-widget');
const todoList = document.getElementById('todo-list');
const todoInputContainer = document.getElementById('todo-input-container');
const todoNewInput = document.getElementById('todo-new-input');
const todoAddBtn = document.getElementById('todo-add-btn');
const todoDateSpan = document.getElementById('todo-current-date');
const todoPrevBtn = document.getElementById('todo-prev-date');
const todoNextBtn = document.getElementById('todo-next-date');

let currentTodoDate = new Date();

function formatDate(date) {
    return date.toISOString().split('T')[0];
}

function updateDateDisplay() {
    const today = new Date();
    const isToday = currentTodoDate.toDateString() === today.toDateString();

    // Check for yesterday/tomorrow for nice labels
    const yesterday = new Date(today); yesterday.setDate(today.getDate() - 1);
    const tomorrow = new Date(today); tomorrow.setDate(today.getDate() + 1);

    if (isToday) {
        todoDateSpan.textContent = "Today";
    } else if (currentTodoDate.toDateString() === yesterday.toDateString()) {
        todoDateSpan.textContent = "Yesterday";
    } else if (currentTodoDate.toDateString() === tomorrow.toDateString()) {
        todoDateSpan.textContent = "Tomorrow";
    } else {
        todoDateSpan.textContent = currentTodoDate.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    }
}

async function fetchTodos() {
    const userStr = localStorage.getItem('macOS_user');
    if (!userStr) {
        todoWidget.classList.add('hidden');
        return;
    }
    todoWidget.classList.remove('hidden');

    const user = JSON.parse(userStr);
    const dateStr = formatDate(currentTodoDate);

    try {
        const res = await fetch(`${API_BASE_URL}/todos?date=${dateStr}`, {
            headers: { 'X-Username': user.name }
        });
        if (res.ok) {
            const todos = await res.json();
            renderTodos(todos);
        }
    } catch (e) {
        console.error("Failed to fetch todos", e);
    }
}

function renderTodos(todos) {
    todoList.innerHTML = '';
    todos.forEach(todo => {
        const div = document.createElement('div');
        div.className = 'todo-item';
        div.innerHTML = `
            <div class="todo-checkbox ${todo.is_completed ? 'checked' : ''}" data-id="${todo.id}"></div>
            <span class="todo-text ${todo.is_completed ? 'checked' : ''}">${todo.text}</span>
            <span class="todo-delete" data-id="${todo.id}">×</span>
        `;

        // Toggle Check
        div.querySelector('.todo-checkbox').addEventListener('click', () => toggleTodo(todo.id, !todo.is_completed));

        // Delete
        div.querySelector('.todo-delete').addEventListener('click', (e) => {
            e.stopPropagation();
            deleteTodo(todo.id);
        });

        todoList.appendChild(div);
    });
}

async function addTodo(text) {
    const userStr = localStorage.getItem('macOS_user');
    if (!userStr) return;
    const user = JSON.parse(userStr);

    try {
        const res = await fetch(`${API_BASE_URL}/todos`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-Username': user.name
            },
            body: JSON.stringify({
                text: text,
                date: formatDate(currentTodoDate)
            })
        });
        if (res.ok) {
            fetchTodos();
            todoNewInput.value = '';
            todoInputContainer.classList.add('hidden');
        }
    } catch (e) {
        console.error("Failed to add todo", e);
    }
}

async function toggleTodo(id, status) {
    const userStr = localStorage.getItem('macOS_user');
    if (!userStr) return;
    const user = JSON.parse(userStr);

    try {
        await fetch(`${API_BASE_URL}/todos/${id}`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                'X-Username': user.name
            },
            body: JSON.stringify({ is_completed: status })
        });
        fetchTodos(); // Refresh to ensure sync
    } catch (e) { console.error(e); }
}

async function deleteTodo(id) {
    const userStr = localStorage.getItem('macOS_user');
    if (!userStr) return;
    const user = JSON.parse(userStr);

    try {
        await fetch(`${API_BASE_URL}/todos/${id}`, {
            method: 'DELETE',
            headers: { 'X-Username': user.name }
        });
        fetchTodos();
    } catch (e) { console.error(e); }
}

// Event Listeners
todoAddBtn?.addEventListener('click', () => {
    todoInputContainer.classList.toggle('hidden');
    if (!todoInputContainer.classList.contains('hidden')) {
        todoNewInput.focus();
    }
});

todoNewInput?.addEventListener('keypress', (e) => {
    if (e.key === 'Enter' && todoNewInput.value.trim()) {
        addTodo(todoNewInput.value.trim());
    }
});

todoPrevBtn?.addEventListener('click', () => {
    currentTodoDate.setDate(currentTodoDate.getDate() - 1);
    updateDateDisplay();
    fetchTodos();
});

todoNextBtn?.addEventListener('click', () => {
    currentTodoDate.setDate(currentTodoDate.getDate() + 1);
    updateDateDisplay();
    fetchTodos();
});

// Init Widget
updateDateDisplay();
fetchTodos(); // Will auto-hide if not logged in
