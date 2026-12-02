// ==========================================
// 1. チャンネル・部活データ定義 & 状態管理
// ==========================================
const clubs = [
    // 運動部
    { name: "野球部", icon: "fa-solid fa-baseball-bat-ball", type: "sports" },
    { name: "サッカー部", icon: "fa-solid fa-futbol", type: "sports" },
    { name: "陸上競技部", icon: "fa-solid fa-person-running", type: "sports" },
    { name: "ソフトテニス部", icon: "fa-solid fa-circle-dot", type: "sports" },
    { name: "卓球部", icon: "fa-solid fa-table-tennis-paddle-ball", type: "sports" },
    { name: "弓道部", icon: "fa-solid fa-bullseye", type: "sports" },
    { name: "バレーボール部", icon: "fa-solid fa-volleyball", type: "sports" },
    { name: "バスケットボール部", icon: "fa-solid fa-basketball", type: "sports" },
    { name: "ハンドボール部", icon: "fa-solid fa-hand-dots", type: "sports" },
    { name: "ソフトボール部", icon: "fa-solid fa-baseball", type: "sports" },
    { name: "バドミントン部", icon: "fa-solid fa-feather-pointed", type: "sports" },
    { name: "水泳部", icon: "fa-solid fa-person-swimming", type: "sports" },
    { name: "ボクシング部", icon: "fa-solid fa-hand-fist", type: "sports" },

    // 文化部
    { name: "CG", icon: "fa-solid fa-laptop-code", type: "culture" },
    { name: "電子工作部", icon: "fa-solid fa-microchip", type: "culture" },
    { name: "吹奏楽部", icon: "fa-solid fa-music", type: "culture" },
    { name: "芸術倶楽部", icon: "fa-solid fa-palette", type: "culture" },
    { name: "機械倶楽部", icon: "fa-solid fa-gear", type: "culture" },
    { name: "建設倶楽部", icon: "fa-solid fa-hammer", type: "culture" },
    { name: "ゲーム制作部", icon: "fa-solid fa-gamepad", type: "culture" },
    { name: "インターアクトクラブ", icon: "fa-solid fa-earth-asia", type: "culture" },
    { name: "食物同好会", icon: "fa-solid fa-utensils", type: "culture" },

    // 生徒会・学校行事・全校交流
    { name: "生徒会執行部", icon: "fa-solid fa-bullhorn", type: "school" },
    { name: "体育祭", icon: "fa-solid fa-flag-checkered", type: "school" },
    { name: "文化祭（天工祭）", icon: "fa-solid fa-masks-theater", type: "school" },
    { name: "進路・資格取得", icon: "fa-solid fa-graduation-cap", type: "school" },
    { name: "全校雑談・質問", icon: "fa-solid fa-comments", type: "school" }
];

// NGワードリスト（必要に応じて追加可能）
const NG_WORDS = [
    "死ね", "殺す", "バカ", "アホ", "キモい", "うざい", "消えろ", "クズ"
];

const POST_COOLDOWN_MS = 10000; // 連投防止クールタイム（10秒）

let appState = {
    isAdmin: false,
    inAdminDashboard: false,
    currentCategory: "",
    currentClub: "",
    currentTab: "public",
    currentSubSection: "timeline",
    attachedImageData: null,
    activeInternalClub: "",
    posts: [],
    reports: [],
    schedules: [],
    polls: {},
    myPostIds: JSON.parse(localStorage.getItem('amakusa_my_posts') || '[]'),
    reactedPosts: JSON.parse(localStorage.getItem('amakusa_reacted_posts') || '{}'),
    lastPostTime: 0
};

let fb = null;
let activityChartInstance = null;
let speechRecognitionInstance = null;
let isRecordingVoice = false;

if (localStorage.getItem('amakusa_v6_dark') === 'true') {
    document.body.classList.add('dark-theme');
}

// ==========================================
// 2. 初期化 & Firebase 動的ロード
// ==========================================
function init() {
    goHome();
    initSpeechRecognition();
    initFirebase();
}

async function initFirebase() {
    try {
        const { initializeApp } = await import("https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js");
        const firestoreModule = await import("https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js");
        const authModule = await import("https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js");

        const firebaseConfig = {
            apiKey: "AIzaSyBfFnSzTo4KZ78q-wlToe6y2LNbyEI5W9E",
            authDomain: "school-bbs-d3d8a.firebaseapp.com",
            projectId: "school-bbs-d3d8a",
            storageBucket: "school-bbs-d3d8a.firebasestorage.app",
            messagingSenderId: "664109097739",
            appId: "1:664109097739:web:d427cecdf4426cba18b80e"
        };

        const app = initializeApp(firebaseConfig);
        const db = firestoreModule.getFirestore(app);
        const auth = authModule.getAuth(app);

        fb = { db, auth, ...firestoreModule, ...authModule };

        // 管理者ログイン状態の自動復元・監視
        fb.onAuthStateChanged(fb.auth, (user) => {
            if (user) {
                appState.isAdmin = true;
                document.getElementById('adminMenuArea').classList.remove('hidden');
                document.getElementById('authStatus').innerHTML = `<i class="fa-solid fa-user-shield"></i> 管理者モード`;
                document.getElementById('adminBtn').innerText = "管理ダッシュボード";
                startReportsListener();
            } else {
                appState.isAdmin = false;
                appState.inAdminDashboard = false;
                document.getElementById('adminMenuArea').classList.add('hidden');
                document.getElementById('reportAlert').classList.add('hidden');
                document.getElementById('authStatus').innerHTML = `<i class="fa-solid fa-user"></i> 一般ユーザー`;
                document.getElementById('adminBtn').innerText = "管理者ログイン";
                document.getElementById('mainNavbar').classList.remove('admin-mode-navbar');
            }
            if (appState.currentClub && appState.currentSubSection === "timeline") {
                renderPosts();
            }
        });

        setupFirestoreListeners();
    } catch (error) {
        console.error("Firebaseの初期化に失敗しました:", error);
    }
}

let unsubscribeReports = null;
function startReportsListener() {
    if (!fb || unsubscribeReports) return;
    const reportsQ = fb.query(fb.collection(fb.db, "reports"), fb.orderBy("createdAt", "desc"));
    unsubscribeReports = fb.onSnapshot(reportsQ, (snapshot) => {
        appState.reports = snapshot.docs.map(d => ({ docId: d.id, ...d.data() }));
        const unhandledCount = appState.reports.filter(r => r.status === "未処理").length;
        const alertEl = document.getElementById("reportAlert");
        if (alertEl) {
            if (unhandledCount > 0 && appState.isAdmin) {
                alertEl.classList.remove("hidden");
            } else {
                alertEl.classList.add("hidden");
            }
        }
        if (appState.inAdminDashboard) {
            calculateStats();
            renderDashboardReports();
        }
    }, (err) => console.error("reports監視エラー:", err));
}

function setupFirestoreListeners() {
    if (!fb) return;

    // 1) 投稿のリアルタイム監視
    const postsQ = fb.query(fb.collection(fb.db, "posts"), fb.orderBy("createdAt", "asc"));
    fb.onSnapshot(postsQ, (snapshot) => {
        appState.posts = snapshot.docs.map(d => ({ docId: d.id, ...d.data() }));
        renderRecentFeed();
        if (appState.currentCategory && !appState.currentClub) {
            renderClubs(appState.currentCategory);
        }
        if (appState.currentClub && appState.currentSubSection === "timeline") {
            renderPosts();
        }
        if (appState.inAdminDashboard) {
            calculateStats();
            renderActivityChart();
        }
    }, (err) => console.error("posts監視エラー:", err));

    // 2) スケジュールのリアルタイム監視
    fb.onSnapshot(fb.collection(fb.db, "schedules"), (snapshot) => {
        appState.schedules = snapshot.docs.map(d => ({ docId: d.id, ...d.data() }));
        if (appState.currentClub && appState.currentSubSection === "calendar") {
            renderSchedule();
        }
    }, (err) => console.error("schedules監視エラー:", err));

    // 3) アンケートのリアルタイム監視
    fb.onSnapshot(fb.collection(fb.db, "polls"), (snapshot) => {
        const pollsMap = {};
        snapshot.docs.forEach(d => {
            pollsMap[d.id] = d.data();
        });
        appState.polls = pollsMap;
        if (appState.currentClub && appState.currentSubSection === "poll") {
            renderPoll();
        }
    }, (err) => console.error("polls監視エラー:", err));
}

// ==========================================
// 3. 画面遷移・カテゴリー選択・新着一覧
// ==========================================
function renderRecentFeed() {
    const container = document.getElementById('recentPostsList');
    if (!container) return;

    // 公開掲示板の最新5件を取得
    const publicRecent = appState.posts
        .filter(p => p.tab === 'public')
        .slice(-5)
        .reverse();

    if (publicRecent.length === 0) {
        container.innerHTML = '<p style="font-size:0.85rem; color:#94a3b8; text-align:center; padding:12px;">まだ投稿がありません。最初の投稿をしてみましょう！</p>';
        return;
    }

    container.innerHTML = publicRecent.map(p => {
        const dateStr = p.createdAt?.toDate ? new Date(p.createdAt.toDate()).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
        const previewText = p.text ? escapeHTML(p.text) : '📷 写真が投稿されました';
        return `
            <div class="recent-item" onclick="openBBS('${escapeHTML(p.club)}')">
                <div class="recent-meta">
                    <span class="recent-club-badge">${escapeHTML(p.club)}</span>
                    <span>${escapeHTML(p.tag || '【総合】')}</span>
                    <span>${escapeHTML(p.name)}</span>
                    <span style="margin-left:auto;">${dateStr}</span>
                </div>
                <div class="recent-text">${previewText}</div>
            </div>
        `;
    }).join('');
}

function selectCategory(type) {
    appState.currentCategory = type;
    document.getElementById('categorySelectionPage').classList.add('hidden');
    document.getElementById('clubSelectionPage').classList.remove('hidden');

    const titleMap = {
        sports: '運動部を選択してください',
        culture: '文化部を選択してください',
        school: '生徒会・学校行事を選択してください'
    };
    document.getElementById('clubCategoryTitle').innerText = titleMap[type] || '選択してください';

    renderClubs(type);
}

function renderClubs(type) {
    const grid = document.getElementById('clubGrid');
    if (!grid) return;

    const now = Date.now();
    const oneDayMs = 24 * 60 * 60 * 1000;
    const filteredClubs = clubs.filter(c => c.type === type);

    grid.innerHTML = filteredClubs.map(c => {
        // 24時間以内に公開投稿があるかチェックしてNEWバッジを表示
        const hasNew = appState.posts.some(p => {
            if (p.club !== c.name || p.tab !== 'public') return false;
            const postTime = p.createdAt?.toDate ? p.createdAt.toDate().getTime() : 0;
            return (now - postTime) < oneDayMs;
        });
        const badgeHTML = hasNew ? `<span class="new-badge">NEW</span>` : '';

        return `
            <div class="club-card" onclick="openBBS('${c.name}')">
                ${badgeHTML}
                <i class="${c.icon}"></i>
                <h3>${c.name}</h3>
            </div>
        `;
    }).join('');
}

function backToCategory() {
    appState.currentCategory = "";
    document.getElementById('clubSelectionPage').classList.add('hidden');
    document.getElementById('categorySelectionPage').classList.remove('hidden');
}

function openBBS(name) {
    appState.currentClub = name;
    document.getElementById('clubTitle').innerText = name;
    document.getElementById('categorySelectionPage').classList.add('hidden');
    document.getElementById('clubSelectionPage').classList.add('hidden');
    document.getElementById('bbsPage').classList.remove('hidden');
    document.getElementById('searchToolbar').classList.remove('hidden');
    document.getElementById('adminDashboardPage').classList.add('hidden');
    switchTab('public');
}

function adminDirectJump(name, targetTab) {
    appState.currentClub = name;
    appState.inAdminDashboard = false;
    if (targetTab === 'internal') { appState.activeInternalClub = name; }
    document.getElementById('clubTitle').innerText = name;
    document.getElementById('categorySelectionPage').classList.add('hidden');
    document.getElementById('clubSelectionPage').classList.add('hidden');
    document.getElementById('bbsPage').classList.remove('hidden');
    document.getElementById('searchToolbar').classList.remove('hidden');
    document.getElementById('adminDashboardPage').classList.add('hidden');
    switchTab(targetTab);
}

function goHome() {
    appState.currentClub = "";
    appState.currentCategory = "";
    appState.inAdminDashboard = false;
    document.getElementById('categorySelectionPage').classList.remove('hidden');
    document.getElementById('clubSelectionPage').classList.add('hidden');
    document.getElementById('bbsPage').classList.add('hidden');
    document.getElementById('adminDashboardPage').classList.add('hidden');
    document.getElementById('searchToolbar').classList.add('hidden');
    if (!appState.isAdmin) {
        document.getElementById('mainNavbar').classList.remove('admin-mode-navbar');
    }
    if (isRecordingVoice && speechRecognitionInstance) { speechRecognitionInstance.stop(); }
}

function backFromBBS() {
    if (appState.isAdmin) {
        switchToAdminDashboard();
    } else if (appState.currentCategory) {
        appState.currentClub = "";
        document.getElementById('bbsPage').classList.add('hidden');
        document.getElementById('searchToolbar').classList.add('hidden');
        document.getElementById('clubSelectionPage').classList.remove('hidden');
    } else {
        goHome();
    }
}

// ==========================================
// 4. 管理者認証（Firebase Auth）& 検索バー
// ==========================================
function handleSearchInput() {
    const searchInput = document.getElementById('searchInput');
    if (!searchInput) return;
    const val = searchInput.value.trim();

    if (val === '#admin' || val === '#adminlogin') {
        searchInput.value = '';
        toggleAdmin();
        return;
    }
    renderPosts();
}

function toggleAdmin() {
    if (appState.isAdmin) {
        switchToAdminDashboard();
    } else {
        openModal('adminLoginModal');
    }
}

async function submitAdminLogin() {
    if (!fb) {
        alert("データベースに接続中です。少し待ってから再度お試しください。");
        return;
    }
    const email = document.getElementById('adminEmailInput').value.trim();
    const pass = document.getElementById('adminPassInput').value;
    if (!email || !pass) {
        alert("メールアドレスとパスワードを入力してください。");
        return;
    }

    const btn = document.getElementById('adminLoginSubmitBtn');
    btn.disabled = true;
    btn.innerText = "認証中...";

    try {
        await fb.signInWithEmailAndPassword(fb.auth, email, pass);
        document.getElementById('adminEmailInput').value = "";
        document.getElementById('adminPassInput').value = "";
        closeModal('adminLoginModal');
        alert("管理者としてログインしました。");
        switchToAdminDashboard();
    } catch (error) {
        console.error("管理者ログインエラー:", error);
        alert("ログインに失敗しました。メールアドレスまたはパスワードが正しくありません。");
    } finally {
        btn.disabled = false;
        btn.innerText = "ログイン";
    }
}

async function logoutAdmin() {
    if (!fb) return;
    if (confirm("管理者モードをログアウトしますか？")) {
        try {
            await fb.signOut(fb.auth);
            if (unsubscribeReports) {
                unsubscribeReports();
                unsubscribeReports = null;
            }
            alert("ログアウトしました。");
            goHome();
        } catch (error) {
            console.error("ログアウトエラー:", error);
        }
    }
}

// ==========================================
// 5. 音声入力
// ==========================================
function initSpeechRecognition() {
    window.SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!window.SpeechRecognition) return;

    speechRecognitionInstance = new window.SpeechRecognition();
    speechRecognitionInstance.lang = 'ja-JP';
    speechRecognitionInstance.interimResults = false;
    speechRecognitionInstance.continuous = false;

    speechRecognitionInstance.onresult = function(event) {
        const voiceText = event.results[0][0].transcript;
        const msgField = document.getElementById('userMsg');
        if (msgField && voiceText) {
            msgField.value = msgField.value ? msgField.value + " " + voiceText : voiceText;
        }
    };

    speechRecognitionInstance.onend = function() {
        isRecordingVoice = false;
        const micBtn = document.getElementById('micBtn');
        if (micBtn) micBtn.classList.remove('recording');
    };

    speechRecognitionInstance.onerror = function(e) {
        console.error("音声入力エラー: ", e);
        isRecordingVoice = false;
        const micBtn = document.getElementById('micBtn');
        if (micBtn) micBtn.classList.remove('recording');
    };
}

function toggleVoiceInput() {
    if (!speechRecognitionInstance) {
        alert("お使いのブラウザは音声入力に対応していません。");
        return;
    }
    const micBtn = document.getElementById('micBtn');
    if (!isRecordingVoice) {
        try {
            speechRecognitionInstance.start();
            isRecordingVoice = true;
            if (micBtn) micBtn.classList.add('recording');
        } catch (e) { console.error(e); }
    } else {
        speechRecognitionInstance.stop();
    }
}

// ==========================================
// 6. タブ・セクション制御（部内パスワード照合）
// ==========================================
async function switchTab(t) {
    if (t === 'internal' && appState.activeInternalClub !== appState.currentClub) {
        if (appState.isAdmin) {
            appState.activeInternalClub = appState.currentClub;
        } else {
            const userPass = prompt(`【${appState.currentClub}】部内連絡パスワードを入力してください。`);
            if (userPass === null) {
                t = 'public';
            } else {
                const isValid = await verifyClubPassword(appState.currentClub, userPass);
                if (isValid) {
                    appState.activeInternalClub = appState.currentClub;
                } else {
                    alert("パスワードが違います。");
                    t = 'public';
                }
            }
        }
    }

    appState.currentTab = t;
    document.getElementById('tab-public').className = t === 'public' ? 'tab active' : 'tab';
    document.getElementById('tab-internal').className = t === 'internal' ? 'tab active' : 'tab';

    const subNavbar = document.getElementById('internalSubNavbar');
    const logoutBtn = document.getElementById('logoutBtn');
    if (t === 'internal') {
        subNavbar.classList.remove('hidden');
        if (!appState.isAdmin && logoutBtn) logoutBtn.classList.remove('hidden');
    } else {
        subNavbar.classList.add('hidden');
        if (logoutBtn) logoutBtn.classList.add('hidden');
        appState.currentSubSection = 'timeline';
    }
    switchSubSection(appState.currentSubSection);
}

async function verifyClubPassword(clubName, inputPass) {
    if (!fb) return false;
    try {
        const snap = await fb.getDoc(fb.doc(fb.db, "clubPasswords", clubName));
        if (snap.exists() && snap.data().pass) {
            return snap.data().pass === inputPass;
        }
        // 未設定時の初期パスワード
        return inputPass === "tech";
    } catch (error) {
        console.error("パスワード照合エラー:", error);
        return false;
    }
}

function logoutInternal() {
    appState.activeInternalClub = "";
    switchTab('public');
}

function switchSubSection(sect) {
    appState.currentSubSection = sect;
    document.querySelectorAll('.sub-nav-btn').forEach(btn => btn.classList.remove('active'));
    const targetedBtn = document.getElementById(`subBtn-${sect}`);
    if (targetedBtn) targetedBtn.classList.add('active');

    document.querySelectorAll('.sub-section').forEach(el => el.classList.add('hidden'));

    if (sect === 'timeline') {
        document.getElementById('sect-timeline').classList.remove('hidden');
        renderPosts();
    } else if (sect === 'calendar') {
        document.getElementById('sect-calendar').classList.remove('hidden');
        renderSchedule();
    } else if (sect === 'poll') {
        document.getElementById('sect-poll').classList.remove('hidden');
        renderPoll();
    }
}

// ==========================================
// 7. 画像自動圧縮 & 投稿ロジック（Storage不要・完全無料対応）
// ==========================================
function handleImagePreview() {
    const file = document.getElementById('imageInput').files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = function(e) {
        const img = new Image();
        img.onload = function() {
            const canvas = document.createElement('canvas');
            const maxDim = 800;
            let width = img.width;
            let height = img.height;
            if (width > height && width > maxDim) {
                height *= maxDim / width;
                width = maxDim;
            } else if (height > maxDim) {
                width *= maxDim / height;
                height = maxDim;
            }
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(img, 0, 0, width, height);

            // Firestore無料枠に直接保存できるよう軽量JPEG圧縮
            let compressedDataUrl = canvas.toDataURL('image/jpeg', 0.65);
            if (compressedDataUrl.length > 750000) {
                compressedDataUrl = canvas.toDataURL('image/jpeg', 0.4);
            }

            appState.attachedImageData = compressedDataUrl;
            document.getElementById('imagePreview').src = compressedDataUrl;
            document.getElementById('imagePreviewContainer').classList.remove('hidden');
            document.getElementById('dropzoneLabel').classList.add('hidden');
        };
        img.src = e.target.result;
    };
    reader.readAsDataURL(file);
}

function removeImage() {
    appState.attachedImageData = null;
    document.getElementById('imageInput').value = "";
    document.getElementById('imagePreviewContainer').classList.add('hidden');
    document.getElementById('dropzoneLabel').classList.remove('hidden');
}

function containsNGWord(text) {
    if (!text) return false;
    const normalized = text.toLowerCase();
    return NG_WORDS.some(word => normalized.includes(word.toLowerCase()));
}

function parseMarkdown(str) {
    let escaped = escapeHTML(str);
    escaped = escaped.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
    return escaped.replace(/(https?:\/\/[^\s]+)/g, '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>');
}

function renderPosts() {
    const win = document.getElementById('postWindow');
    const gallery = document.getElementById('galleryWindow');
    if (!win) return;

    let clubPosts = appState.posts
        .filter(p => p.club === appState.currentClub && p.tab === appState.currentTab)
        .map((p, index) => ({ ...p, displayNum: index + 1 }));

    const searchWord = document.getElementById('searchInput').value.trim().toLowerCase();
    const selectedTag = document.getElementById('filterTag').value;
    if (searchWord) clubPosts = clubPosts.filter(p => (p.text || "").toLowerCase().includes(searchWord));
    if (selectedTag) clubPosts = clubPosts.filter(p => p.tag === selectedTag);
    if (document.getElementById('filterImgCheck').checked) clubPosts = clubPosts.filter(p => p.img);

    if (gallery) {
        const imagePosts = clubPosts.filter(p => p.img);
        if (imagePosts.length === 0) {
            gallery.innerHTML = '<p style="font-size:0.85rem; color:#94a3b8; text-align:center; grid-column: span 2; padding: 20px 0;">まだ写真はありません</p>';
        } else {
            gallery.innerHTML = imagePosts.slice().reverse().map(p => `
                <img src="${p.img}" class="gallery-item" onclick="openLightbox('${p.img}')" title="${escapeHTML(p.name)}さんの投稿">
            `).join('');
        }
    }

    if (clubPosts.length === 0) {
        win.innerHTML = '<p style="text-align:center; padding:20px; color:#94a3b8;">投稿がありません。</p>';
        return;
    }

    win.innerHTML = clubPosts.map(p => {
        const repliesHTML = (p.replies || []).map(r => `
            <div class="reply-item"><strong>↳ ${escapeHTML(r.name)}</strong>: <div>${escapeHTML(r.text)}</div></div>
        `).join('');

        const photoBadge = p.img ? `<span style="color: var(--primary); font-size: 0.75rem;"><i class="fa-solid fa-image"></i> 写真あり</span>` : '';
        const textContent = p.text ? parseMarkdown(p.text) : `<span style="color:#94a3b8; font-style:italic;">(写真のみの投稿)</span>`;
        const inlineImgHTML = p.img ? `<img src="${p.img}" class="p-inline-img" onclick="openLightbox('${p.img}')" loading="lazy">` : '';
        const dateStr = p.createdAt?.toDate ? new Date(p.createdAt.toDate()).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '送信中...';

        // リアクション集計
        const reactions = p.reactions || { like: 0, fire: 0, clap: 0 };
        const myReact = appState.reactedPosts[p.docId] || {};

        // 管理者または投稿者本人なら削除ボタンを表示
        const canDelete = appState.isAdmin || appState.myPostIds.includes(p.docId);

        return `
            <div class="post">
                <div class="p-meta">
                    <span class="p-num">No.${p.displayNum}</span>
                    <span class="p-tag">${escapeHTML(p.tag || '【総合】')}</span>
                    <span class="p-name">${escapeHTML(p.name)}</span>
                    <span style="font-size:0.75rem;">${dateStr}</span>
                    ${photoBadge}
                </div>
                <div class="p-text">${textContent}</div>
                ${inlineImgHTML}
                <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-top:10px;">
                    <div class="reaction-bar">
                        <button class="btn-react ${myReact.like ? 'reacted' : ''}" onclick="toggleReaction('${p.docId}', 'like')">👍 ${reactions.like || 0}</button>
                        <button class="btn-react ${myReact.fire ? 'reacted' : ''}" onclick="toggleReaction('${p.docId}', 'fire')">🔥 ${reactions.fire || 0}</button>
                        <button class="btn-react ${myReact.clap ? 'reacted' : ''}" onclick="toggleReaction('${p.docId}', 'clap')">👏 ${reactions.clap || 0}</button>
                    </div>
                    <div style="display:flex; gap:8px; align-items:center;">
                        <button class="btn btn-primary" style="font-size:0.75rem; padding:4px 8px;" onclick="openReplyModal('${p.docId}')">返信</button>
                        <button class="btn btn-report" onclick="reportPost('${p.docId}')">通報</button>
                        ${canDelete ? `<button class="btn btn-del" onclick="deletePostById('${p.docId}')">削除</button>` : ''}
                    </div>
                </div>
                ${repliesHTML ? `<div class="replies-container">${repliesHTML}</div>` : ''}
            </div>
        `;
    }).join('');
}

async function postMessage() {
    if (!fb) {
        alert("データベースに接続中です。数秒後にもう一度お試しください。");
        return;
    }

    const name = document.getElementById('userName').value.trim() || "名無しさん";
    const text = document.getElementById('userMsg').value.trim();
    if (!text && !appState.attachedImageData) return;

    // 1) NGワードチェック
    if (containsNGWord(name) || containsNGWord(text)) {
        alert("不適切な言葉が含まれているため投稿できません。表現を見直してください。");
        return;
    }

    // 2) 連投防止クールタイムチェック（管理者は除外）
    const now = Date.now();
    if (!appState.isAdmin && (now - appState.lastPostTime) < POST_COOLDOWN_MS) {
        const remain = Math.ceil((POST_COOLDOWN_MS - (now - appState.lastPostTime)) / 1000);
        alert(`連続投稿を防ぐため、あと ${remain} 秒お待ちください。`);
        return;
    }

    const sendBtn = document.getElementById('sendBtn');
    if (sendBtn) sendBtn.disabled = true;

    try {
        const docRef = await fb.addDoc(fb.collection(fb.db, "posts"), {
            club: appState.currentClub,
            tab: appState.currentTab,
            name: name,
            tag: document.getElementById('postTag').value,
            text: text,
            img: appState.attachedImageData || null,
            reactions: { like: 0, fire: 0, clap: 0 },
            replies: [],
            createdAt: fb.serverTimestamp()
        });

        // 自分の投稿IDとしてローカルに保存（自己削除用）
        appState.myPostIds.push(docRef.id);
        localStorage.setItem('amakusa_my_posts', JSON.stringify(appState.myPostIds));
        appState.lastPostTime = Date.now();

        removeImage();
        document.getElementById('userMsg').value = "";
    } catch (error) {
        console.error("投稿エラー:", error);
        alert("投稿の送信に失敗しました。Firebaseのルール設定を確認してください。");
    } finally {
        if (sendBtn) sendBtn.disabled = false;
    }
}

async function toggleReaction(docId, type) {
    if (!fb) return;
    const post = appState.posts.find(p => p.docId === docId);
    if (!post) return;

    if (!appState.reactedPosts[docId]) appState.reactedPosts[docId] = {};
    const already = !!appState.reactedPosts[docId][type];
    const diff = already ? -1 : 1;

    try {
        await fb.updateDoc(fb.doc(fb.db, "posts", docId), {
            [`reactions.${type}`]: fb.increment(diff)
        });
        appState.reactedPosts[docId][type] = !already;
        localStorage.setItem('amakusa_reacted_posts', JSON.stringify(appState.reactedPosts));
    } catch (error) {
        console.error("リアクション更新エラー:", error);
    }
}

function openReplyModal(docId) {
    const post = appState.posts.find(p => p.docId === docId);
    if (!post) return;
    document.getElementById('replyTargetPostId').value = docId;
    document.getElementById('replyTargetPreview').innerText = `${post.name}: ${(post.text || "(写真投稿)").substring(0, 30)}...`;
    openModal('replyModal');
}

async function submitReply() {
    if (!fb) return;
    const docId = document.getElementById('replyTargetPostId').value;
    const name = document.getElementById('replyName').value.trim() || "名無しさん";
    const text = document.getElementById('replyMsg').value.trim();
    if (!text || !docId) return;

    if (containsNGWord(name) || containsNGWord(text)) {
        alert("不適切な言葉が含まれているため返信できません。");
        return;
    }

    try {
        const postRef = fb.doc(fb.db, "posts", docId);
        await fb.updateDoc(postRef, {
            replies: fb.arrayUnion({
                name,
                text,
                date: new Date().toLocaleString('ja-JP')
            })
        });
        closeModal('replyModal');
        document.getElementById('replyMsg').value = "";
    } catch (error) {
        console.error("返信エラー:", error);
        alert("返信の送信に失敗しました。");
    }
}

// ==========================================
// 8. スケジュール・アンケート（Firestore連携）
// ==========================================
function renderSchedule() {
    const list = document.getElementById('scheduleList');
    const clubScheds = appState.schedules
        .filter(s => s.club === appState.currentClub)
        .sort((a, b) => new Date(a.date) - new Date(b.date));

    list.innerHTML = clubScheds.length ? clubScheds.map(s => `
        <div class="schedule-large-item">
            <div><strong>${escapeHTML(s.date)}</strong> - ${escapeHTML(s.text)}</div>
            ${appState.isAdmin ? `<button class="btn btn-del" onclick="deleteSchedule('${s.docId}')">削除</button>` : ''}
        </div>
    `).join('') : '<p style="text-align:center; color:#94a3b8;">予定はありません。</p>';
}

async function addSchedule() {
    if (!fb) return;
    const date = document.getElementById('schedDate').value;
    const text = document.getElementById('schedText').value.trim();
    if (!date || !text) return;

    if (containsNGWord(text)) {
        alert("不適切な言葉が含まれています。");
        return;
    }

    try {
        await fb.addDoc(fb.collection(fb.db, "schedules"), {
            club: appState.currentClub,
            date,
            text,
            createdAt: fb.serverTimestamp()
        });
        document.getElementById('schedDate').value = "";
        document.getElementById('schedText').value = "";
    } catch (error) {
        console.error("スケジュール追加エラー:", error);
        alert("予定の追加に失敗しました。");
    }
}

async function deleteSchedule(docId) {
    if (!fb) return;
    try {
        await fb.deleteDoc(fb.doc(fb.db, "schedules", docId));
    } catch (error) {
        console.error("スケジュール削除エラー:", error);
    }
}

function renderPoll() {
    const area = document.getElementById('activePollArea');
    const poll = appState.polls[appState.currentClub];
    if (!poll) {
        area.innerHTML = '<p style="text-align:center; color:#94a3b8;">現在アンケートはありません。</p>';
        return;
    }

    const isExpired = poll.deadline && new Date() > new Date(poll.deadline);
    const localVotedKey = `amakusa_voted_${appState.currentClub}_${poll.pollId || ''}`;
    const hasVoted = localStorage.getItem(localVotedKey) === 'true';

    let statusText = "";
    if (isExpired) {
        statusText = `<span style="color:var(--danger); font-weight:bold;">[受付終了]</span>`;
    } else if (poll.deadline) {
        const dl = new Date(poll.deadline);
        statusText = `<span style="color:#64748b; font-size:0.8rem;">(締切: ${dl.getMonth()+1}/${dl.getDate()} ${String(dl.getHours()).padStart(2, '0')}:${String(dl.getMinutes()).padStart(2, '0')})</span>`;
    }

    area.innerHTML = `<div class="poll-large-box">
        <h4>Q. ${escapeHTML(poll.question)} ${statusText}</h4>` +
        poll.options.map((opt, idx) => {
            const disabled = (isExpired || hasVoted) ? "disabled style='opacity:0.6; cursor:not-allowed;'" : "";
            return `
                <div class="poll-option-row">
                    <button class="poll-vote-btn" ${disabled} onclick="votePoll(${idx})">
                        <span>${escapeHTML(opt)}</span>
                        <span>${poll.votes[idx]}票</span>
                    </button>
                </div>
            `;
        }).join('') +
        (hasVoted ? `<p style="font-size:0.8rem; color:#059669; margin-top:5px;">※すでに投票済みです。</p>` : '') +
        (appState.isAdmin ? `<button class="btn btn-del" style="width:100%; margin-top:10px;" onclick="deletePoll()">強制終了</button>` : '') +
    `</div>`;
}

async function createPoll() {
    if (!fb) return;
    const q = document.getElementById('pollQuestion').value.trim();
    const o1 = document.getElementById('pollOpt1').value.trim();
    const o2 = document.getElementById('pollOpt2').value.trim();
    const deadlineVal = document.getElementById('pollDeadline').value;
    if (!q || !o1 || !o2) return;

    if (containsNGWord(q) || containsNGWord(o1) || containsNGWord(o2)) {
        alert("不適切な言葉が含まれています。");
        return;
    }

    try {
        await fb.setDoc(fb.doc(fb.db, "polls", appState.currentClub), {
            pollId: Date.now().toString(),
            question: q,
            options: [o1, o2],
            votes: [0, 0],
            deadline: deadlineVal ? deadlineVal : null
        });
        closeModal('createPollModal');
        document.getElementById('pollQuestion').value = "";
        document.getElementById('pollOpt1').value = "";
        document.getElementById('pollOpt2').value = "";
        document.getElementById('pollDeadline').value = "";
    } catch (error) {
        console.error("アンケート作成エラー:", error);
        alert("アンケートの作成に失敗しました。");
    }
}

async function votePoll(idx) {
    if (!fb) return;
    const poll = appState.polls[appState.currentClub];
    if (!poll) return;

    if (poll.deadline && new Date() > new Date(poll.deadline)) {
        alert("このアンケートは既に締め切られています。");
        return;
    }

    const localVotedKey = `amakusa_voted_${appState.currentClub}_${poll.pollId || ''}`;
    if (localStorage.getItem(localVotedKey) === 'true') {
        alert("アンケートには1回しか投票できません。");
        return;
    }

    const newVotes = [...poll.votes];
    newVotes[idx]++;

    try {
        await fb.updateDoc(fb.doc(fb.db, "polls", appState.currentClub), {
            votes: newVotes
        });
        localStorage.setItem(localVotedKey, 'true');
    } catch (error) {
        console.error("投票エラー:", error);
        alert("投票に失敗しました。");
    }
}

async function deletePoll() {
    if (!fb) return;
    try {
        await fb.deleteDoc(fb.doc(fb.db, "polls", appState.currentClub));
    } catch (error) {
        console.error("アンケート削除エラー:", error);
    }
}

// ==========================================
// 9. ライトボックス
// ==========================================
function openLightbox(imgSrc) {
    const lightbox = document.getElementById('imageLightbox');
    const lightboxImg = document.getElementById('lightboxTargetImg');
    const downloadBtn = document.getElementById('lightboxDownloadBtn');
    if (lightbox && lightboxImg) {
        lightboxImg.src = imgSrc;
        if (downloadBtn) { downloadBtn.href = imgSrc; }
        lightbox.classList.remove('hidden');
    }
}

function closeLightbox() {
    const lightbox = document.getElementById('imageLightbox');
    if (lightbox) lightbox.classList.add('hidden');
}

// ==========================================
// 10. 管理者ダッシュボード・通報・削除
// ==========================================
function switchToAdminDashboard() {
    if (!appState.isAdmin) {
        openModal('adminLoginModal');
        return;
    }
    appState.inAdminDashboard = true;
    document.getElementById('categorySelectionPage').classList.add('hidden');
    document.getElementById('clubSelectionPage').classList.add('hidden');
    document.getElementById('bbsPage').classList.add('hidden');
    document.getElementById('searchToolbar').classList.add('hidden');
    document.getElementById('adminDashboardPage').classList.remove('hidden');
    document.getElementById('mainNavbar').classList.add('admin-mode-navbar');
    calculateStats();
    renderDashboardReports();
    renderAdminClubControl();
    renderActivityChart();
}

function exitAdminDashboard() { goHome(); }

function calculateStats() {
    const unhandledReports = appState.reports.filter(r => r.status === "未処理").length;
    document.getElementById('stat-reports').innerText = unhandledReports;
    document.getElementById('stat-posts').innerText = appState.posts.length;
    document.getElementById('stat-clubs').innerText = clubs.length;
}

function renderActivityChart() {
    if (typeof Chart === "undefined") return;
    const ctxChart = document.getElementById('activityChart').getContext('2d');
    if (activityChartInstance) activityChartInstance.destroy();
    activityChartInstance = new Chart(ctxChart, {
        type: 'bar',
        data: {
            labels: clubs.map(c => c.name),
            datasets: [{
                label: '投稿総数',
                data: clubs.map(c => appState.posts.filter(p => p.club === c.name).length),
                backgroundColor: 'rgba(0, 121, 107, 0.6)'
            }]
        },
        options: { responsive: true, maintainAspectRatio: false }
    });
}

function renderDashboardReports() {
    const list = document.getElementById('dashReportList');
    if (!list) return;
    if (appState.reports.length === 0) {
        list.innerHTML = '<p style="text-align:center; padding:10px;">通報はありません。</p>';
        return;
    }
    list.innerHTML = appState.reports.map(r => `
        <div style="background:var(--bg); padding:10px; margin-bottom:5px; border-radius:6px; border:1px solid var(--border); font-size:0.85rem;">
            <small>${escapeHTML(r.club)} [${escapeHTML(r.status)}]</small>
            <div><strong>${escapeHTML(r.postName)}</strong>: ${escapeHTML(r.postText)}</div>
            ${r.status === '未処理' ? `
                <div style="display:flex; gap:5px; margin-top:5px;">
                    <button class="btn btn-del" onclick="handleReport('${r.docId}', '${r.postDocId}', 'delete')">強制削除</button>
                    <button class="btn btn-admin" style="font-size:0.75rem;" onclick="handleReport('${r.docId}', '${r.postDocId}', 'ignore')">放置（保留）</button>
                </div>
            ` : ''}
        </div>
    `).join('');
}

async function handleReport(reportDocId, postDocId, action) {
    if (!fb || !appState.isAdmin) return;
    try {
        if (action === 'delete') {
            if (postDocId) {
                await fb.deleteDoc(fb.doc(fb.db, "posts", postDocId)).catch(() => {});
            }
            await fb.updateDoc(fb.doc(fb.db, "reports", reportDocId), { status: "削除済" });
        } else if (action === 'ignore') {
            await fb.updateDoc(fb.doc(fb.db, "reports", reportDocId), { status: "保留・放置" });
        }
    } catch (error) {
        console.error("通報処理エラー:", error);
    }
}

function renderAdminClubControl() {
    document.getElementById('adminClubControlGrid').innerHTML = clubs.map(c => `
        <div class="admin-control-card">
            <div class="admin-club-info"><strong>${c.name}</strong></div>
            <div class="admin-club-pwd-box">
                <span>新パス:</span>
                <input type="text" id="pwdInput-${c.name}" placeholder="初期値: tech">
                <button class="btn btn-primary" style="padding:4px 8px; font-size:0.75rem;" onclick="updateClubPassword('${c.name}')">変更</button>
            </div>
            <div class="admin-club-btns">
                <button class="btn btn-admin" style="padding:4px 8px; font-size:0.75rem;" onclick="adminDirectJump('${c.name}', 'public')"><i class="fa-solid fa-globe"></i> 公開BBS</button>
                <button class="btn btn-primary" style="padding:4px 8px; font-size:0.75rem;" onclick="adminDirectJump('${c.name}', 'internal')"><i class="fa-solid fa-lock"></i> 部内BBS</button>
            </div>
        </div>
    `).join('');
}

async function updateClubPassword(clubName) {
    if (!fb || !appState.isAdmin) return;
    const input = document.getElementById(`pwdInput-${clubName}`);
    if (!input) return;
    const newPwd = input.value.trim();
    if (!newPwd) {
        alert("新しいパスワードを入力してください。");
        return;
    }
    try {
        await fb.setDoc(fb.doc(fb.db, "clubPasswords", clubName), { pass: newPwd });
        input.value = "";
        input.placeholder = "変更完了！";
        setTimeout(() => input.placeholder = "初期値: tech", 2000);
    } catch (error) {
        console.error("パスワード更新エラー:", error);
        alert("パスワードの更新に失敗しました。");
    }
}

async function reportPost(postDocId) {
    if (!fb) return;
    const post = appState.posts.find(p => p.docId === postDocId);
    if (!post) return;
    if (!confirm("この投稿を通報しますか？")) return;

    try {
        await fb.addDoc(fb.collection(fb.db, "reports"), {
            club: post.club,
            tab: post.tab,
            postDocId: postDocId,
            postName: post.name || "名無しさん",
            postText: post.text || "(写真投稿)",
            status: "未処理",
            createdAt: fb.serverTimestamp()
        });
        alert("通報が完了しました。管理者が確認します。");
    } catch (error) {
        console.error("通報エラー:", error);
        alert("通報の送信に失敗しました。");
    }
}

async function deletePostById(postDocId) {
    if (!fb) return;
    const canDelete = appState.isAdmin || appState.myPostIds.includes(postDocId);
    if (!canDelete) return;

    if (!confirm("この投稿を削除しますか？")) return;
    try {
        await fb.deleteDoc(fb.doc(fb.db, "posts", postDocId));
    } catch (error) {
        console.error("削除エラー:", error);
        alert("削除に失敗しました。");
    }
}

// ==========================================
// 11. 共通ユーティリティ
// ==========================================
function openModal(id) { document.getElementById(id).classList.remove('hidden'); }
function closeModal(id) { document.getElementById(id).classList.add('hidden'); }
function toggleMenu() {
    const menu = document.getElementById('sideMenu');
    const overlay = document.getElementById('menuOverlay');
    if (menu && overlay) { menu.classList.toggle('open'); overlay.classList.toggle('open'); }
}
function toggleDarkMode() {
    const d = document.body.classList.toggle('dark-theme');
    localStorage.setItem('amakusa_v6_dark', d);
}
function escapeHTML(str) {
    if (!str) return "";
    return String(str)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

document.addEventListener("DOMContentLoaded", init);