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

// NGワードリスト
const NG_WORDS = [
    "死ね", "殺す", "バカ", "アホ", "キモい", "うざい", "消えろ", "クズ"
];

const POST_COOLDOWN_MS = 10000; // 連投防止クールタイム（10秒）

let appState = {
    currentUser: null,       // Firebase Auth ユーザーオブジェクト
    userDisplayName: "",     // ユーザーの表示名
    isAdmin: false,          // 管理者フラグ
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
    favoriteClubs: JSON.parse(localStorage.getItem('amakusa_fav_clubs') || '[]'),
    myPostIds: JSON.parse(localStorage.getItem('amakusa_my_posts') || '[]'),
    // 1投稿につき1回制限: { [postDocId]: 'like' | 'fire' | 'clap' }
    reactedPosts: JSON.parse(localStorage.getItem('amakusa_reacted_single_v8') || '{}'),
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
    renderFavoriteBar();
    initSpeechRecognition();
    initFirebase();

    // 初回アクセス時にガイドライン未同意なら表示
    if (localStorage.getItem('amakusa_guideline_agreed_v8') !== 'true') {
        setTimeout(() => openModal('guidelineModal'), 600);
    }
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

        // ログイン状態の監視（一般ユーザー・管理者共通）
        fb.onAuthStateChanged(fb.auth, async (user) => {
            appState.currentUser = user;
            const isAdminSession = sessionStorage.getItem('amakusa_admin_session') === 'true';

            if (user) {
                // Firestoreのusersコレクションからユーザープロフィール＆管理者権限を取得
                let profileData = {};
                try {
                    const userSnap = await fb.getDoc(fb.doc(fb.db, "users", user.uid));
                    if (userSnap.exists()) {
                        profileData = userSnap.data();
                    }
                } catch (e) {
                    console.warn("ユーザープロフィールの取得スキップ:", e);
                }

                appState.userDisplayName = profileData.displayName || user.displayName || user.email.split('@')[0];
                appState.isAdmin = !!(profileData.isAdmin || isAdminSession);

                // ユーザーが過去にリアクションした履歴をFirestoreから復元・同期
                if (profileData.reactedPosts && typeof profileData.reactedPosts === 'object') {
                    appState.reactedPosts = { ...appState.reactedPosts, ...profileData.reactedPosts };
                    localStorage.setItem('amakusa_reacted_single_v8', JSON.stringify(appState.reactedPosts));
                }

                // フォームの表示名を自動セット
                const userNameInput = document.getElementById('userName');
                const replyNameInput = document.getElementById('replyName');
                if (userNameInput) userNameInput.value = appState.userDisplayName;
                if (replyNameInput) replyNameInput.value = appState.userDisplayName;

                updateAuthUI();
                if (appState.isAdmin) {
                    startReportsListener();
                }
            } else {
                appState.userDisplayName = "";
                appState.isAdmin = false;
                appState.inAdminDashboard = false;
                sessionStorage.removeItem('amakusa_admin_session');
                updateAuthUI();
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

function updateAuthUI() {
    const user = appState.currentUser;
    const isAdmin = appState.isAdmin;

    const navUserLabel = document.getElementById('navUserLabel');
    const authStatus = document.getElementById('authStatus');
    const authSubEmail = document.getElementById('authSubEmail');
    const menuGuestAuthItem = document.getElementById('menuGuestAuthItem');
    const menuUserProfileItem = document.getElementById('menuUserProfileItem');
    const menuUserLogoutItem = document.getElementById('menuUserLogoutItem');
    const adminMenuArea = document.getElementById('adminMenuArea');
    const adminBtn = document.getElementById('adminBtn');
    const postLoginLockBox = document.getElementById('postLoginLockBox');
    const postFormFields = document.getElementById('postFormFields');

    if (user) {
        if (isAdmin) {
            navUserLabel.innerText = `管理者: ${appState.userDisplayName}`;
            authStatus.innerHTML = `<i class="fa-solid fa-user-shield" style="color:var(--primary);"></i> 管理者（${escapeHTML(appState.userDisplayName)}）`;
            adminMenuArea.classList.remove('hidden');
            adminBtn.innerText = "管理ダッシュボード";
        } else {
            navUserLabel.innerText = appState.userDisplayName;
            authStatus.innerHTML = `<i class="fa-solid fa-user-check" style="color:#059669;"></i> ${escapeHTML(appState.userDisplayName)}`;
            adminMenuArea.classList.add('hidden');
            adminBtn.innerText = "管理者ログイン";
            document.getElementById('mainNavbar').classList.remove('admin-mode-navbar');
        }
        authSubEmail.innerText = user.email;
        menuGuestAuthItem.classList.add('hidden');
        menuUserProfileItem.classList.remove('hidden');
        menuUserLogoutItem.classList.remove('hidden');

        if (postLoginLockBox) postLoginLockBox.classList.add('hidden');
        if (postFormFields) postFormFields.classList.remove('hidden');
    } else {
        navUserLabel.innerText = "ログイン / 登録";
        authStatus.innerHTML = `<i class="fa-solid fa-user-slash"></i> ゲスト（未ログイン）`;
        authSubEmail.innerText = "投稿・リアクションにはログインが必要です";
        menuGuestAuthItem.classList.remove('hidden');
        menuUserProfileItem.classList.add('hidden');
        menuUserLogoutItem.classList.add('hidden');
        adminMenuArea.classList.add('hidden');
        document.getElementById('reportAlert').classList.add('hidden');
        adminBtn.innerText = "管理者ログイン";
        document.getElementById('mainNavbar').classList.remove('admin-mode-navbar');

        if (postLoginLockBox) postLoginLockBox.classList.remove('hidden');
        if (postFormFields) postFormFields.classList.add('hidden');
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
// 3. 一般ユーザー認証・プロフィール管理
// ==========================================
function handleNavUserClick() {
    if (appState.currentUser) {
        openProfileModal();
    } else {
        openUserAuthModal('login');
    }
}

function openUserAuthModal(mode = 'login') {
    switchUserAuthTab(mode);
    openModal('userAuthModal');
}

function switchUserAuthTab(mode) {
    const loginTab = document.getElementById('authTabLogin');
    const regTab = document.getElementById('authTabRegister');
    const loginPane = document.getElementById('userLoginPane');
    const regPane = document.getElementById('userRegisterPane');

    if (mode === 'login') {
        loginTab.classList.add('active');
        regTab.classList.remove('active');
        loginPane.classList.remove('hidden');
        regPane.classList.add('hidden');
    } else {
        regTab.classList.add('active');
        loginTab.classList.remove('active');
        regPane.classList.remove('hidden');
        loginPane.classList.add('hidden');
    }
}

async function submitUserLogin() {
    if (!fb) {
        alert("データベースに接続中です。少し待ってから再度お試しください。");
        return;
    }
    const email = document.getElementById('userLoginEmail').value.trim();
    const pass = document.getElementById('userLoginPass').value;
    if (!email || !pass) {
        alert("メールアドレスとパスワードを入力してください。");
        return;
    }

    const btn = document.getElementById('userLoginSubmitBtn');
    btn.disabled = true;
    btn.innerText = "ログイン中...";

    try {
        await fb.signInWithEmailAndPassword(fb.auth, email, pass);
        document.getElementById('userLoginEmail').value = "";
        document.getElementById('userLoginPass').value = "";
        closeModal('userAuthModal');
        alert("ログインしました！");
    } catch (error) {
        console.error("ログインエラー:", error);
        alert("ログインに失敗しました。メールアドレスまたはパスワードを確認してください。");
    } finally {
        btn.disabled = false;
        btn.innerText = "ログイン";
    }
}

async function submitUserRegister() {
    if (!fb) {
        alert("データベースに接続中です。少し待ってから再度お試しください。");
        return;
    }
    const displayName = document.getElementById('userRegName').value.trim();
    const email = document.getElementById('userRegEmail').value.trim();
    const pass = document.getElementById('userRegPass').value;
    const agreed = document.getElementById('userRegAgreeCheck').checked;

    if (!displayName || !email || !pass) {
        alert("表示名・メールアドレス・パスワードをすべて入力してください。");
        return;
    }
    if (containsNGWord(displayName)) {
        alert("表示名に不適切な言葉が含まれています。");
        return;
    }
    if (pass.length < 6) {
        alert("パスワードは6文字以上で入力してください。");
        return;
    }
    if (!agreed) {
        alert("アカウント登録には「利用ガイドライン（規約）」への同意が必要です。");
        return;
    }

    const btn = document.getElementById('userRegSubmitBtn');
    btn.disabled = true;
    btn.innerText = "登録処理中...";

    try {
        const cred = await fb.createUserWithEmailAndPassword(fb.auth, email, pass);
        await fb.updateProfile(cred.user, { displayName });
        await fb.setDoc(fb.doc(fb.db, "users", cred.user.uid), {
            displayName,
            email,
            isAdmin: false,
            reactedPosts: {},
            createdAt: fb.serverTimestamp()
        });

        localStorage.setItem('amakusa_guideline_agreed_v8', 'true');
        appState.userDisplayName = displayName;
        document.getElementById('userRegName').value = "";
        document.getElementById('userRegEmail').value = "";
        document.getElementById('userRegPass').value = "";
        document.getElementById('userRegAgreeCheck').checked = false;

        closeModal('userAuthModal');
        alert(`アカウント登録が完了しました！ようこそ、${displayName} さん。`);
    } catch (error) {
        console.error("新規登録エラー:", error);
        if (error.code === 'auth/email-already-in-use') {
            alert("このメールアドレスは既に登録されています。ログイン画面からログインしてください。");
        } else if (error.code === 'auth/invalid-email') {
            alert("有効なメールアドレス形式で入力してください。");
        } else {
            alert("アカウント登録に失敗しました: " + error.message);
        }
    } finally {
        btn.disabled = false;
        btn.innerText = "アカウント登録";
    }
}

async function logoutUser() {
    if (!fb || !appState.currentUser) return;
    if (!confirm("ログアウトしますか？")) return;
    try {
        await fb.signOut(fb.auth);
        sessionStorage.removeItem('amakusa_admin_session');
        appState.activeInternalClub = "";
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

function openProfileModal() {
    if (!appState.currentUser) return;
    document.getElementById('profileEmailDisplay').innerText = `登録メールアドレス: ${appState.currentUser.email}`;
    document.getElementById('profileDisplayNameInput').value = appState.userDisplayName;
    openModal('profileModal');
}

async function saveUserProfile() {
    if (!fb || !appState.currentUser) return;
    const newName = document.getElementById('profileDisplayNameInput').value.trim();
    if (!newName) {
        alert("表示名を入力してください。");
        return;
    }
    if (containsNGWord(newName)) {
        alert("表示名に不適切な言葉が含まれています。");
        return;
    }
    try {
        await fb.updateProfile(appState.currentUser, { displayName: newName });
        await fb.setDoc(fb.doc(fb.db, "users", appState.currentUser.uid), {
            displayName: newName,
            email: appState.currentUser.email
        }, { merge: true });

        appState.userDisplayName = newName;
        const userNameInput = document.getElementById('userName');
        const replyNameInput = document.getElementById('replyName');
        if (userNameInput) userNameInput.value = newName;
        if (replyNameInput) replyNameInput.value = newName;
        updateAuthUI();
        closeModal('profileModal');
        alert("表示名を更新しました。");
    } catch (error) {
        console.error("プロフィール保存エラー:", error);
        alert("保存に失敗しました。");
    }
}

function acceptGuidelines() {
    localStorage.setItem('amakusa_guideline_agreed_v8', 'true');
    closeModal('guidelineModal');
}

// ==========================================
// 4. 画面遷移・カテゴリー選択・お気に入り・新着一覧
// ==========================================
function toggleFavoriteClub(event, clubName) {
    event.stopPropagation();
    const idx = appState.favoriteClubs.indexOf(clubName);
    if (idx >= 0) {
        appState.favoriteClubs.splice(idx, 1);
    } else {
        appState.favoriteClubs.push(clubName);
    }
    localStorage.setItem('amakusa_fav_clubs', JSON.stringify(appState.favoriteClubs));
    renderFavoriteBar();
    if (appState.currentCategory) {
        renderClubs(appState.currentCategory);
    }
}

function renderFavoriteBar() {
    const box = document.getElementById('favoriteBarBox');
    const list = document.getElementById('favoriteChipsList');
    if (!box || !list) return;

    if (appState.favoriteClubs.length === 0) {
        box.classList.add('hidden');
        return;
    }
    box.classList.remove('hidden');
    list.innerHTML = appState.favoriteClubs.map(name => {
        const clubObj = clubs.find(c => c.name === name);
        const icon = clubObj ? clubObj.icon : 'fa-solid fa-star';
        return `
            <div class="fav-chip" onclick="openBBS('${escapeHTML(name)}')">
                <i class="${icon}" style="color:var(--primary);"></i>
                <span>${escapeHTML(name)}</span>
            </div>
        `;
    }).join('');
}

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
        const hasNew = appState.posts.some(p => {
            if (p.club !== c.name || p.tab !== 'public') return false;
            const postTime = p.createdAt?.toDate ? p.createdAt.toDate().getTime() : 0;
            return (now - postTime) < oneDayMs;
        });
        const badgeHTML = hasNew ? `<span class="new-badge">NEW</span>` : '';
        const isFav = appState.favoriteClubs.includes(c.name);

        return `
            <div class="club-card" onclick="openBBS('${c.name}')">
                <button class="fav-star-btn ${isFav ? 'active' : ''}" onclick="toggleFavoriteClub(event, '${c.name}')" title="お気に入り登録">
                    <i class="fa-solid fa-star"></i>
                </button>
                ${badgeHTML}
                <i class="${c.icon} club-main-icon"></i>
                <h3>${c.name}</h3>
            </div>
        `;
    }).join('');
}

function backToCategory() {
    appState.currentCategory = "";
    document.getElementById('clubSelectionPage').classList.add('hidden');
    document.getElementById('categorySelectionPage').classList.remove('hidden');
    renderFavoriteBar();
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
    renderFavoriteBar();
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
// 5. 管理者認証（Firebase Auth）& 検索バー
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
        // 1. Firebase Auth で認証
        const cred = await fb.signInWithEmailAndPassword(fb.auth, email, pass);

        // 2. セッションと管理者フラグをセット
        sessionStorage.setItem('amakusa_admin_session', 'true');
        appState.isAdmin = true;

        // 3. Firestoreのusersドキュメント更新（ルール制限があってもログイン自体は止めない）
        try {
            await fb.setDoc(fb.doc(fb.db, "users", cred.user.uid), {
                isAdmin: true,
                email: cred.user.email
            }, { merge: true });
        } catch (dbError) {
            console.warn("Firestoreへの管理者フラグ保存をスキップしました:", dbError);
        }

        updateAuthUI();
        startReportsListener();

        document.getElementById('adminEmailInput').value = "";
        document.getElementById('adminPassInput').value = "";
        closeModal('adminLoginModal');

        alert("管理者ログインに成功しました。");
        switchToAdminDashboard();

    } catch (error) {
        console.error("管理者ログインエラー:", error.code, error.message);
        if (error.code === 'auth/invalid-credential' || error.code === 'auth/wrong-password' || error.code === 'auth/user-not-found') {
            alert("メールアドレスまたはパスワードが正しくありません。");
        } else if (error.code === 'auth/invalid-email') {
            alert("メールアドレスの形式が正しくありません。");
        } else if (error.code === 'auth/too-many-requests') {
            alert("試行回数が多すぎます。しばらく時間を置いてから再度お試しください。");
        } else {
            alert("ログインに失敗しました: " + error.message);
        }
    } finally {
        btn.disabled = false;
        btn.innerText = "管理者ログイン";
    }
}

async function logoutAdmin() {
    if (!fb) return;
    if (confirm("管理者モードをログアウトしますか？")) {
        try {
            sessionStorage.removeItem('amakusa_admin_session');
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
// 6. 音声入力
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
// 7. タブ・セクション制御（部内パスワード照合）
// ==========================================
async function switchTab(t) {
    if (t === 'internal') {
        if (!appState.currentUser) {
            alert("「部内連絡」を利用するには、まずログインしてください。");
            openUserAuthModal('login');
            return;
        }
        if (appState.activeInternalClub !== appState.currentClub) {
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
// 8. 画像自動圧縮 & 投稿・編集・リアクションロジック
// ==========================================
function handleImagePreview() {
    if (!appState.currentUser) {
        alert("写真を添付するにはログインが必要です。");
        document.getElementById('imageInput').value = "";
        openUserAuthModal('login');
        return;
    }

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

function isOwnPost(post) {
    if (appState.currentUser && post.authorUid && post.authorUid === appState.currentUser.uid) {
        return true;
    }
    return appState.myPostIds.includes(post.docId);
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
            <div class="reply-item"><strong>↳ ${escapeHTML(r.name)}</strong> <small style="color:#94a3b8;">(${escapeHTML(r.date || '')})</small>: <div>${escapeHTML(r.text)}</div></div>
        `).join('');

        const photoBadge = p.img ? `<span style="color: var(--primary); font-size: 0.75rem;"><i class="fa-solid fa-image"></i> 写真あり</span>` : '';
        const textContent = p.text ? parseMarkdown(p.text) : `<span style="color:#94a3b8; font-style:italic;">(写真のみの投稿)</span>`;
        const inlineImgHTML = p.img ? `<img src="${p.img}" class="p-inline-img" onclick="openLightbox('${p.img}')" loading="lazy">` : '';
        const dateStr = p.createdAt?.toDate ? new Date(p.createdAt.toDate()).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '送信中...';
        const verifiedBadge = p.authorUid ? `<span class="p-verified" title="認証済み会員"><i class="fa-solid fa-circle-check"></i></span>` : '';
        const editedBadge = p.edited ? `<span class="p-edited">(編集済)</span>` : '';

        // 1投稿につき1回制限のリアクション判定
        const reactions = p.reactions || { like: 0, fire: 0, clap: 0 };
        const reactedUids = p.reactedUids || {};
        let selectedType = appState.reactedPosts[p.docId] || null;
        if (appState.currentUser && reactedUids[appState.currentUser.uid]) {
            selectedType = reactedUids[appState.currentUser.uid];
        }
        const hasAlreadyReacted = !!selectedType;

        const own = isOwnPost(p);
        const canDelete = appState.isAdmin || own;

        return `
            <div class="post">
                <div class="p-meta">
                    <span class="p-num">No.${p.displayNum}</span>
                    <span class="p-tag">${escapeHTML(p.tag || '【総合】')}</span>
                    <span class="p-name">${escapeHTML(p.name)}</span>
                    ${verifiedBadge}
                    <span style="font-size:0.75rem;">${dateStr}</span>
                    ${editedBadge}
                    ${photoBadge}
                </div>
                <div class="p-text">${textContent}</div>
                ${inlineImgHTML}
                <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-top:10px;">
                    <div class="reaction-bar" title="${hasAlreadyReacted ? 'この投稿にはリアクション済みです（1投稿1回まで）' : 'リアクションを選択（1回のみ）'}">
                        <button class="btn-react ${selectedType === 'like' ? 'reacted' : ''}" ${hasAlreadyReacted ? 'disabled' : ''} onclick="addSingleReaction('${p.docId}', 'like')">👍 ${reactions.like || 0}</button>
                        <button class="btn-react ${selectedType === 'fire' ? 'reacted' : ''}" ${hasAlreadyReacted ? 'disabled' : ''} onclick="addSingleReaction('${p.docId}', 'fire')">🔥 ${reactions.fire || 0}</button>
                        <button class="btn-react ${selectedType === 'clap' ? 'reacted' : ''}" ${hasAlreadyReacted ? 'disabled' : ''} onclick="addSingleReaction('${p.docId}', 'clap')">👏 ${reactions.clap || 0}</button>
                    </div>
                    <div style="display:flex; gap:6px; align-items:center;">
                        <button class="btn btn-primary" style="font-size:0.75rem; padding:4px 8px;" onclick="openReplyModal('${p.docId}')">返信</button>
                        ${own ? `<button class="btn btn-edit" onclick="openEditPostModal('${p.docId}')">編集</button>` : ''}
                        <button class="btn btn-report" onclick="openReportModal('${p.docId}')">通報</button>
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
    if (!appState.currentUser) {
        alert("投稿するにはログインが必要です。");
        openUserAuthModal('login');
        return;
    }

    const name = document.getElementById('userName').value.trim() || appState.userDisplayName || "名無しさん";
    const text = document.getElementById('userMsg').value.trim();
    if (!text && !appState.attachedImageData) return;

    if (containsNGWord(name) || containsNGWord(text)) {
        alert("不適切な言葉が含まれているため投稿できません。表現を見直してください。");
        return;
    }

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
            authorUid: appState.currentUser.uid,
            name: name,
            tag: document.getElementById('postTag').value,
            text: text,
            img: appState.attachedImageData || null,
            reactions: { like: 0, fire: 0, clap: 0 },
            reactedUids: {},
            replies: [],
            edited: false,
            createdAt: fb.serverTimestamp()
        });

        appState.myPostIds.push(docRef.id);
        localStorage.setItem('amakusa_my_posts', JSON.stringify(appState.myPostIds));
        appState.lastPostTime = Date.now();

        removeImage();
        document.getElementById('userMsg').value = "";
    } catch (error) {
        console.error("投稿エラー:", error);
        alert("投稿の送信に失敗しました。");
    } finally {
        if (sendBtn) sendBtn.disabled = false;
    }
}

// 1投稿につき1回だけリアクション可能にする処理
async function addSingleReaction(docId, type) {
    if (!fb) return;
    if (!appState.currentUser) {
        alert("リアクションするにはログインが必要です。");
        openUserAuthModal('login');
        return;
    }

    const post = appState.posts.find(p => p.docId === docId);
    if (!post) return;

    const uid = appState.currentUser.uid;
    const reactedUids = post.reactedUids || {};

    // すでにこの投稿にリアクション済みの場合はブロック
    if (appState.reactedPosts[docId] || reactedUids[uid]) {
        alert("1つの投稿に対してリアクションできるのは1回までです。");
        return;
    }

    // 二重クリック防止のため先にローカル記録
    appState.reactedPosts[docId] = type;
    localStorage.setItem('amakusa_reacted_single_v8', JSON.stringify(appState.reactedPosts));
    renderPosts();

    try {
        await fb.updateDoc(fb.doc(fb.db, "posts", docId), {
            [`reactions.${type}`]: fb.increment(1),
            [`reactedUids.${uid}`]: type
        });
        await fb.setDoc(fb.doc(fb.db, "users", uid), {
            reactedPosts: { [docId]: type }
        }, { merge: true });
    } catch (error) {
        console.error("リアクション更新エラー:", error);
        delete appState.reactedPosts[docId];
        localStorage.setItem('amakusa_reacted_single_v8', JSON.stringify(appState.reactedPosts));
        renderPosts();
    }
}

function openEditPostModal(docId) {
    const post = appState.posts.find(p => p.docId === docId);
    if (!post || !isOwnPost(post)) return;
    document.getElementById('editPostDocId').value = docId;
    document.getElementById('editPostTag').value = post.tag || "【総合】";
    document.getElementById('editPostText').value = post.text || "";
    openModal('editPostModal');
}

async function submitEditPost() {
    if (!fb) return;
    const docId = document.getElementById('editPostDocId').value;
    const newTag = document.getElementById('editPostTag').value;
    const newText = document.getElementById('editPostText').value.trim();

    const post = appState.posts.find(p => p.docId === docId);
    if (!post || !isOwnPost(post)) return;

    if (!newText && !post.img) {
        alert("本文を入力してください。");
        return;
    }
    if (containsNGWord(newText)) {
        alert("不適切な言葉が含まれているため更新できません。");
        return;
    }

    try {
        await fb.updateDoc(fb.doc(fb.db, "posts", docId), {
            tag: newTag,
            text: newText,
            edited: true
        });
        closeModal('editPostModal');
    } catch (error) {
        console.error("投稿編集エラー:", error);
        alert("投稿の更新に失敗しました。");
    }
}

function openReplyModal(docId) {
    if (!appState.currentUser) {
        alert("返信するにはログインが必要です。");
        openUserAuthModal('login');
        return;
    }
    const post = appState.posts.find(p => p.docId === docId);
    if (!post) return;
    document.getElementById('replyTargetPostId').value = docId;
    document.getElementById('replyName').value = appState.userDisplayName || "名無しさん";
    document.getElementById('replyTargetPreview').innerText = `${post.name}: ${(post.text || "(写真投稿)").substring(0, 30)}...`;
    openModal('replyModal');
}

async function submitReply() {
    if (!fb || !appState.currentUser) return;
    const docId = document.getElementById('replyTargetPostId').value;
    const name = document.getElementById('replyName').value.trim() || appState.userDisplayName || "名無しさん";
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
                authorUid: appState.currentUser.uid,
                name,
                text,
                date: new Date().toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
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
// 9. スケジュール・アンケート（Firestore連携）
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
    if (!fb || !appState.currentUser) return;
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
            authorUid: appState.currentUser.uid,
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
    const uidSuffix = appState.currentUser ? appState.currentUser.uid : 'guest';
    const localVotedKey = `amakusa_voted_${appState.currentClub}_${poll.pollId || ''}_${uidSuffix}`;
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
    if (!fb || !appState.currentUser) return;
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
    if (!fb || !appState.currentUser) return;
    const poll = appState.polls[appState.currentClub];
    if (!poll) return;

    if (poll.deadline && new Date() > new Date(poll.deadline)) {
        alert("このアンケートは既に締め切られています。");
        return;
    }

    const uidSuffix = appState.currentUser.uid;
    const localVotedKey = `amakusa_voted_${appState.currentClub}_${poll.pollId || ''}_${uidSuffix}`;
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
// 10. ライトボックス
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
// 11. 管理者ダッシュボード・通報・削除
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
            <small>${escapeHTML(r.club)} [${escapeHTML(r.status)}] ${r.reason ? `・理由: <strong>${escapeHTML(r.reason)}</strong>` : ''}</small>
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

function openReportModal(postDocId) {
    if (!appState.currentUser) {
        alert("通報機能を利用するにはログインが必要です。");
        openUserAuthModal('login');
        return;
    }
    document.getElementById('reportTargetPostId').value = postDocId;
    openModal('reportModal');
}

async function submitReportPost() {
    if (!fb || !appState.currentUser) return;
    const postDocId = document.getElementById('reportTargetPostId').value;
    const reason = document.getElementById('reportReasonSelect').value;
    const post = appState.posts.find(p => p.docId === postDocId);
    if (!post) return;

    try {
        await fb.addDoc(fb.collection(fb.db, "reports"), {
            club: post.club,
            tab: post.tab,
            postDocId: postDocId,
            postName: post.name || "名無しさん",
            postText: post.text || "(写真投稿)",
            reason: reason,
            reporterUid: appState.currentUser.uid,
            status: "未処理",
            createdAt: fb.serverTimestamp()
        });
        closeModal('reportModal');
        alert("通報が完了しました。管理者が内容を確認します。");
    } catch (error) {
        console.error("通報エラー:", error);
        alert("通報の送信に失敗しました。");
    }
}

async function deletePostById(postDocId) {
    if (!fb) return;
    const post = appState.posts.find(p => p.docId === postDocId);
    if (!post) return;
    const canDelete = appState.isAdmin || isOwnPost(post);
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
// 12. 共通ユーティリティ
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