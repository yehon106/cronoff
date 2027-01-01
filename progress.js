/* Cronoff Phase 7h: streak, daily challenge, score, learning path, sharing and friends. No server: everything stays on this device. */
(function () {
  "use strict";
  var LIVE = "https://cronoff.vercel.app/", META = "cronoff-meta", PROG = "cronoff-progress";
  var STR = {
    en: { btn: "Progress", title: "Your progress", score: "Score", streak: "Day streak", daily: "Daily challenge", solve: "Solve today's", done: "✓ Done today", path: "Learning path", l1: "Level 1: Basics", l2: "Level 2: Building blocks", l3: "Level 3: Problem solving", friends: "Friends", none: "No friends yet. Send your results; when a friend sends theirs, open the link here.", you: "You", name: "Your name", share: "Share my results", app: "Share Cronoff", close: "Close", copied: "Link copied", manual: "Copy this link:", bad: "That results link is damaged.", msg: "My Cronoff score: {s}, streak: {k} days. Can you beat it?", appMsg: "Cronoff: run code in your browser.", days: "{k} days", on: "as of {d}", ask: "Add {n} to your friends?", add: "Add", no: "Not now", load: "Could not load. Connect once, then it works offline." },
    he: { btn: "התקדמות", title: "ההתקדמות שלך", score: "ניקוד", streak: "רצף ימים", daily: "האתגר היומי", solve: "לפתור את האתגר של היום", done: "✓ בוצע היום", path: "מסלול למידה", l1: "רמה 1: יסודות", l2: "רמה 2: אבני בניין", l3: "רמה 3: פתרון בעיות", friends: "חברים", none: "אין עדיין חברים. שלחו את התוצאות שלכם; כשחבר ישלח את שלו, פתחו את הקישור כאן.", you: "אני", name: "השם שלך", share: "שיתוף התוצאות שלי", app: "שיתוף Cronoff", close: "סגירה", copied: "הקישור הועתק", manual: "העתיקו את הקישור:", bad: "קישור התוצאות פגום.", msg: "הניקוד שלי ב-Cronoff: {s}, רצף: {k} ימים. אפשר לנצח?", appMsg: "Cronoff: להריץ קוד בדפדפן.", days: "{k} ימים", on: "נכון ל-{d}", ask: "להוסיף את {n} לחברים?", add: "הוספה", no: "לא עכשיו", load: "הטעינה נכשלה. התחברו פעם אחת ואז זה יעבוד גם בלי רשת." },
    ar: { btn: "التقدّم", title: "تقدّمك", score: "النقاط", streak: "الأيام المتتالية", daily: "تحدي اليوم", solve: "حلّ تحدي اليوم", done: "✓ أُنجز اليوم", path: "مسار التعلّم", l1: "المستوى 1: الأساسيات", l2: "المستوى 2: لبنات البناء", l3: "المستوى 3: حل المسائل", friends: "الأصدقاء", none: "لا يوجد أصدقاء بعد. أرسل نتائجك؛ وعندما يرسل صديق نتائجه، افتح الرابط هنا.", you: "أنت", name: "اسمك", share: "مشاركة نتائجي", app: "مشاركة Cronoff", close: "إغلاق", copied: "تم نسخ الرابط", manual: "انسخ هذا الرابط:", bad: "رابط النتائج هذا تالف.", msg: "نقاطي في Cronoff: {s}، الأيام المتتالية: {k}. هل يمكنك التغلب عليّ؟", appMsg: "Cronoff: شغّل الشيفرة في متصفحك.", days: "الأيام: {k}", on: "بتاريخ {d}", ask: "إضافة {n} إلى أصدقائك؟", add: "إضافة", no: "ليس الآن", load: "تعذّر التحميل. اتصل بالإنترنت مرة واحدة، وبعدها يعمل دون اتصال." },
    fa: { btn: "پیشرفت", title: "پیشرفت شما", score: "امتیاز", streak: "روزهای پیاپی", daily: "چالش روز", solve: "حل چالش امروز", done: "✓ امروز انجام شد", path: "مسیر یادگیری", l1: "سطح ۱: مبانی", l2: "سطح ۲: اجزای سازنده", l3: "سطح ۳: حل مسئله", friends: "دوستان", none: "هنوز دوستی ندارید. نتایج خود را بفرستید؛ وقتی دوستی نتایجش را فرستاد، پیوند را اینجا باز کنید.", you: "شما", name: "نام شما", share: "هم‌رسانی نتایج من", app: "هم‌رسانی Cronoff", close: "بستن", copied: "پیوند کپی شد", manual: "این پیوند را کپی کنید:", bad: "این پیوند نتایج خراب است.", msg: "امتیاز من در Cronoff: {s}، روزهای پیاپی: {k}. می‌توانی از من جلو بزنی؟", appMsg: "Cronoff: کد را در مرورگر اجرا کنید.", days: "روزها: {k}", on: "تا تاریخ {d}", ask: "{n} به دوستانتان اضافه شود؟", add: "افزودن", no: "الان نه", load: "بارگیری نشد. یک بار به اینترنت وصل شوید؛ پس از آن آفلاین هم کار می‌کند." },
    es: { btn: "Progreso", title: "Tu progreso", score: "Puntos", streak: "Racha de días", daily: "Reto del día", solve: "Resolver el de hoy", done: "✓ Hecho hoy", path: "Ruta de aprendizaje", l1: "Nivel 1: Fundamentos", l2: "Nivel 2: Piezas básicas", l3: "Nivel 3: Resolución de problemas", friends: "Amigos", none: "Aún no tienes amigos. Envía tus resultados; cuando un amigo envíe los suyos, abre el enlace aquí.", you: "Tú", name: "Tu nombre", share: "Compartir mis resultados", app: "Compartir Cronoff", close: "Cerrar", copied: "Enlace copiado", manual: "Copia este enlace:", bad: "Ese enlace de resultados está dañado.", msg: "Mi puntuación en Cronoff: {s}, racha: {k} días. ¿Puedes superarla?", appMsg: "Cronoff: ejecuta código en tu navegador.", days: "Días: {k}", on: "a fecha de {d}", ask: "¿Añadir a {n} a tus amigos?", add: "Añadir", no: "Ahora no", load: "No se pudo cargar. Conéctate una vez y después funcionará sin conexión." },
    fr: { btn: "Progression", title: "Votre progression", score: "Score", streak: "Série de jours", daily: "Défi du jour", solve: "Résoudre celui d’aujourd’hui", done: "✓ Fait aujourd’hui", path: "Parcours d’apprentissage", l1: "Niveau 1 : les bases", l2: "Niveau 2 : les briques", l3: "Niveau 3 : résolution de problèmes", friends: "Amis", none: "Pas encore d’amis. Envoyez vos résultats ; quand un ami envoie les siens, ouvrez le lien ici.", you: "Vous", name: "Votre nom", share: "Partager mes résultats", app: "Partager Cronoff", close: "Fermer", copied: "Lien copié", manual: "Copiez ce lien :", bad: "Ce lien de résultats est endommagé.", msg: "Mon score Cronoff : {s}, série : {k} jours. Vous faites mieux ?", appMsg: "Cronoff : exécutez du code dans votre navigateur.", days: "Jours : {k}", on: "au {d}", ask: "Ajouter {n} à vos amis ?", add: "Ajouter", no: "Pas maintenant", load: "Échec du chargement. Connectez-vous une fois, ensuite cela fonctionne hors ligne." },
    de: { btn: "Fortschritt", title: "Dein Fortschritt", score: "Punkte", streak: "Tage in Folge", daily: "Tagesaufgabe", solve: "Heutige lösen", done: "✓ Heute erledigt", path: "Lernpfad", l1: "Stufe 1: Grundlagen", l2: "Stufe 2: Bausteine", l3: "Stufe 3: Probleme lösen", friends: "Freunde", none: "Noch keine Freunde. Sende deine Ergebnisse; wenn ein Freund seine sendet, öffne den Link hier.", you: "Du", name: "Dein Name", share: "Meine Ergebnisse teilen", app: "Cronoff teilen", close: "Schließen", copied: "Link kopiert", manual: "Kopiere diesen Link:", bad: "Dieser Ergebnislink ist beschädigt.", msg: "Mein Cronoff-Punktestand: {s}, Serie: {k} Tage. Schaffst du mehr?", appMsg: "Cronoff: Code im Browser ausführen.", days: "Tage: {k}", on: "Stand {d}", ask: "{n} zu deinen Freunden hinzufügen?", add: "Hinzufügen", no: "Nicht jetzt", load: "Laden fehlgeschlagen. Einmal verbinden, danach geht es auch offline." },
    it: { btn: "Progressi", title: "I tuoi progressi", score: "Punteggio", streak: "Giorni di fila", daily: "Sfida del giorno", solve: "Risolvi quella di oggi", done: "✓ Fatta oggi", path: "Percorso di apprendimento", l1: "Livello 1: Basi", l2: "Livello 2: Mattoni fondamentali", l3: "Livello 3: Risoluzione di problemi", friends: "Amici", none: "Ancora nessun amico. Invia i tuoi risultati; quando un amico invia i suoi, apri qui il link.", you: "Tu", name: "Il tuo nome", share: "Condividi i miei risultati", app: "Condividi Cronoff", close: "Chiudi", copied: "Link copiato", manual: "Copia questo link:", bad: "Il link dei risultati è danneggiato.", msg: "Il mio punteggio su Cronoff: {s}, serie: {k} giorni. Riesci a batterlo?", appMsg: "Cronoff: esegui codice nel browser.", days: "Giorni: {k}", on: "al {d}", ask: "Aggiungere {n} agli amici?", add: "Aggiungi", no: "Non ora", load: "Caricamento non riuscito. Connettiti una volta, poi funziona offline." },
    pt: { btn: "Progresso", title: "Seu progresso", score: "Pontos", streak: "Dias seguidos", daily: "Desafio do dia", solve: "Resolver o de hoje", done: "✓ Feito hoje", path: "Trilha de aprendizado", l1: "Nível 1: Fundamentos", l2: "Nível 2: Blocos de construção", l3: "Nível 3: Resolução de problemas", friends: "Amigos", none: "Ainda não há amigos. Envie seus resultados; quando um amigo enviar os dele, abra o link aqui.", you: "Você", name: "Seu nome", share: "Compartilhar meus resultados", app: "Compartilhar o Cronoff", close: "Fechar", copied: "Link copiado", manual: "Copie este link:", bad: "Esse link de resultados está danificado.", msg: "Minha pontuação no Cronoff: {s}, sequência: {k} dias. Consegue superar?", appMsg: "Cronoff: execute código no navegador.", days: "Dias: {k}", on: "em {d}", ask: "Adicionar {n} aos seus amigos?", add: "Adicionar", no: "Agora não", load: "Não foi possível carregar. Conecte-se uma vez e depois funciona offline." },
    nl: { btn: "Voortgang", title: "Je voortgang", score: "Score", streak: "Dagen op rij", daily: "Uitdaging van de dag", solve: "Die van vandaag oplossen", done: "✓ Vandaag gedaan", path: "Leerpad", l1: "Niveau 1: Basis", l2: "Niveau 2: Bouwstenen", l3: "Niveau 3: Problemen oplossen", friends: "Vrienden", none: "Nog geen vrienden. Stuur je resultaten; als een vriend de zijne stuurt, open dan de link hier.", you: "Jij", name: "Je naam", share: "Mijn resultaten delen", app: "Cronoff delen", close: "Sluiten", copied: "Link gekopieerd", manual: "Kopieer deze link:", bad: "Die resultatenlink is beschadigd.", msg: "Mijn Cronoff-score: {s}, reeks: {k} dagen. Kun jij dat verbeteren?", appMsg: "Cronoff: voer code uit in je browser.", days: "Dagen: {k}", on: "op {d}", ask: "{n} aan je vrienden toevoegen?", add: "Toevoegen", no: "Niet nu", load: "Laden mislukt. Maak één keer verbinding, daarna werkt het offline." },
    pl: { btn: "Postępy", title: "Twoje postępy", score: "Wynik", streak: "Seria dni", daily: "Wyzwanie dnia", solve: "Rozwiąż dzisiejsze", done: "✓ Zrobione dzisiaj", path: "Ścieżka nauki", l1: "Poziom 1: Podstawy", l2: "Poziom 2: Klocki", l3: "Poziom 3: Rozwiązywanie problemów", friends: "Znajomi", none: "Nie masz jeszcze znajomych. Wyślij swoje wyniki; gdy znajomy wyśle swoje, otwórz link tutaj.", you: "Ty", name: "Twoje imię", share: "Udostępnij moje wyniki", app: "Udostępnij Cronoff", close: "Zamknij", copied: "Link skopiowany", manual: "Skopiuj ten link:", bad: "Ten link z wynikami jest uszkodzony.", msg: "Mój wynik w Cronoff: {s}, seria dni: {k}. Pobijesz go?", appMsg: "Cronoff: uruchamiaj kod w przeglądarce.", days: "Dni: {k}", on: "stan na {d}", ask: "Dodać {n} do znajomych?", add: "Dodaj", no: "Nie teraz", load: "Nie udało się wczytać. Połącz się raz, potem działa offline." },
    ru: { btn: "Прогресс", title: "Ваш прогресс", score: "Очки", streak: "Дней подряд", daily: "Задача дня", solve: "Решить сегодняшнюю", done: "✓ Сегодня выполнено", path: "Путь обучения", l1: "Уровень 1: Основы", l2: "Уровень 2: Строительные блоки", l3: "Уровень 3: Решение задач", friends: "Друзья", none: "Друзей пока нет. Отправьте свои результаты; когда друг пришлёт свои, откройте ссылку здесь.", you: "Вы", name: "Ваше имя", share: "Поделиться результатами", app: "Поделиться Cronoff", close: "Закрыть", copied: "Ссылка скопирована", manual: "Скопируйте эту ссылку:", bad: "Эта ссылка с результатами повреждена.", msg: "Мой счёт в Cronoff: {s}, дней подряд: {k}. Сможете лучше?", appMsg: "Cronoff: запускайте код в браузере.", days: "Дней: {k}", on: "на {d}", ask: "Добавить {n} в друзья?", add: "Добавить", no: "Не сейчас", load: "Не удалось загрузить. Подключитесь один раз, потом будет работать без сети." },
    uk: { btn: "Поступ", title: "Ваш поступ", score: "Бали", streak: "Днів поспіль", daily: "Завдання дня", solve: "Розв’язати сьогоднішнє", done: "✓ Сьогодні виконано", path: "Навчальний шлях", l1: "Рівень 1: Основи", l2: "Рівень 2: Будівельні блоки", l3: "Рівень 3: Розв’язування задач", friends: "Друзі", none: "Друзів ще немає. Надішліть свої результати; коли друг надішле свої, відкрийте посилання тут.", you: "Ви", name: "Ваше ім’я", share: "Поділитися результатами", app: "Поділитися Cronoff", close: "Закрити", copied: "Посилання скопійовано", manual: "Скопіюйте це посилання:", bad: "Це посилання з результатами пошкоджене.", msg: "Мій рахунок у Cronoff: {s}, днів поспіль: {k}. Зможете краще?", appMsg: "Cronoff: запускайте код у браузері.", days: "Днів: {k}", on: "станом на {d}", ask: "Додати {n} до друзів?", add: "Додати", no: "Не зараз", load: "Не вдалося завантажити. Під’єднайтеся один раз, потім працюватиме без мережі." },
    tr: { btn: "İlerleme", title: "İlerlemen", score: "Puan", streak: "Gün serisi", daily: "Günün görevi", solve: "Bugünkünü çöz", done: "✓ Bugün tamamlandı", path: "Öğrenme yolu", l1: "Seviye 1: Temeller", l2: "Seviye 2: Yapı taşları", l3: "Seviye 3: Problem çözme", friends: "Arkadaşlar", none: "Henüz arkadaş yok. Sonuçlarını gönder; bir arkadaşın kendi sonuçlarını gönderince bağlantıyı burada aç.", you: "Sen", name: "Adın", share: "Sonuçlarımı paylaş", app: "Cronoff’u paylaş", close: "Kapat", copied: "Bağlantı kopyalandı", manual: "Bu bağlantıyı kopyala:", bad: "Bu sonuç bağlantısı bozuk.", msg: "Cronoff puanım: {s}, seri: {k} gün. Geçebilir misin?", appMsg: "Cronoff: tarayıcında kod çalıştır.", days: "Gün: {k}", on: "{d} itibarıyla", ask: "{n} arkadaşlarına eklensin mi?", add: "Ekle", no: "Şimdi değil", load: "Yüklenemedi. Bir kez bağlan, sonra çevrimdışı da çalışır." },
    hi: { btn: "प्रगति", title: "आपकी प्रगति", score: "स्कोर", streak: "लगातार दिन", daily: "आज की चुनौती", solve: "आज वाली हल करें", done: "✓ आज पूरी हुई", path: "सीखने का रास्ता", l1: "स्तर 1: बुनियादी बातें", l2: "स्तर 2: निर्माण खंड", l3: "स्तर 3: समस्या समाधान", friends: "दोस्त", none: "अभी कोई दोस्त नहीं। अपने नतीजे भेजें; जब कोई दोस्त अपने भेजे, तो लिंक यहाँ खोलें।", you: "आप", name: "आपका नाम", share: "मेरे नतीजे साझा करें", app: "Cronoff साझा करें", close: "बंद करें", copied: "लिंक कॉपी हो गया", manual: "यह लिंक कॉपी करें:", bad: "नतीजों का यह लिंक खराब है।", msg: "मेरा Cronoff स्कोर: {s}, लगातार दिन: {k}। क्या आप इसे पार कर सकते हैं?", appMsg: "Cronoff: अपने ब्राउज़र में कोड चलाएँ।", days: "दिन: {k}", on: "{d} तक", ask: "{n} को दोस्तों में जोड़ें?", add: "जोड़ें", no: "अभी नहीं", load: "लोड नहीं हो सका। एक बार इंटरनेट से जुड़ें, फिर यह ऑफ़लाइन भी चलेगा।" },
    id: { btn: "Progres", title: "Progresmu", score: "Skor", streak: "Hari beruntun", daily: "Tantangan harian", solve: "Selesaikan yang hari ini", done: "✓ Selesai hari ini", path: "Jalur belajar", l1: "Level 1: Dasar", l2: "Level 2: Blok penyusun", l3: "Level 3: Pemecahan masalah", friends: "Teman", none: "Belum ada teman. Kirim hasilmu; saat teman mengirim hasilnya, buka tautannya di sini.", you: "Kamu", name: "Namamu", share: "Bagikan hasilku", app: "Bagikan Cronoff", close: "Tutup", copied: "Tautan disalin", manual: "Salin tautan ini:", bad: "Tautan hasil itu rusak.", msg: "Skor Cronoff-ku: {s}, beruntun: {k} hari. Bisa mengalahkannya?", appMsg: "Cronoff: jalankan kode di browser.", days: "Hari: {k}", on: "per {d}", ask: "Tambahkan {n} ke temanmu?", add: "Tambahkan", no: "Jangan sekarang", load: "Gagal memuat. Sambungkan sekali, setelah itu bisa dipakai luring." },
    vi: { btn: "Tiến độ", title: "Tiến độ của bạn", score: "Điểm", streak: "Chuỗi ngày", daily: "Thử thách hằng ngày", solve: "Giải bài hôm nay", done: "✓ Hôm nay đã xong", path: "Lộ trình học", l1: "Cấp 1: Cơ bản", l2: "Cấp 2: Khối xây dựng", l3: "Cấp 3: Giải quyết vấn đề", friends: "Bạn bè", none: "Chưa có bạn bè. Hãy gửi kết quả của bạn; khi bạn bè gửi kết quả của họ, mở liên kết tại đây.", you: "Bạn", name: "Tên của bạn", share: "Chia sẻ kết quả của tôi", app: "Chia sẻ Cronoff", close: "Đóng", copied: "Đã sao chép liên kết", manual: "Sao chép liên kết này:", bad: "Liên kết kết quả này bị hỏng.", msg: "Điểm Cronoff của tôi: {s}, chuỗi: {k} ngày. Bạn vượt được không?", appMsg: "Cronoff: chạy mã ngay trong trình duyệt.", days: "Số ngày: {k}", on: "tính đến {d}", ask: "Thêm {n} vào danh sách bạn bè?", add: "Thêm", no: "Để sau", load: "Không tải được. Kết nối một lần, sau đó dùng được ngoại tuyến." },
    zh: { btn: "进度", title: "你的进度", score: "积分", streak: "连续天数", daily: "每日挑战", solve: "解今天的题", done: "✓ 今日已完成", path: "学习路线", l1: "第 1 级：基础", l2: "第 2 级：构建模块", l3: "第 3 级：解决问题", friends: "好友", none: "还没有好友。发送你的成绩；好友发来成绩后，在这里打开链接。", you: "你", name: "你的名字", share: "分享我的成绩", app: "分享 Cronoff", close: "关闭", copied: "链接已复制", manual: "请复制此链接：", bad: "该成绩链接已损坏。", msg: "我的 Cronoff 积分：{s}，连续 {k} 天。你能超过我吗？", appMsg: "Cronoff：在浏览器中运行代码。", days: "{k} 天", on: "截至 {d}", ask: "将 {n} 添加为好友？", add: "添加", no: "暂不", load: "加载失败。联网一次后即可离线使用。" },
    ja: { btn: "進捗", title: "あなたの進捗", score: "スコア", streak: "連続日数", daily: "今日のチャレンジ", solve: "今日の問題を解く", done: "✓ 今日は完了", path: "学習コース", l1: "レベル1：基礎", l2: "レベル2：構成要素", l3: "レベル3：問題解決", friends: "友達", none: "まだ友達がいません。結果を送りましょう。友達から結果が届いたら、ここでリンクを開いてください。", you: "あなた", name: "あなたの名前", share: "結果を共有", app: "Cronoff を共有", close: "閉じる", copied: "リンクをコピーしました", manual: "このリンクをコピーしてください：", bad: "この結果リンクは壊れています。", msg: "私の Cronoff スコア：{s}、連続 {k} 日。超えられる？", appMsg: "Cronoff：ブラウザでコードを実行。", days: "{k} 日", on: "{d} 時点", ask: "{n} を友達に追加しますか？", add: "追加", no: "今はしない", load: "読み込めませんでした。一度接続すれば、以後はオフラインでも使えます。" },
    ko: { btn: "진행 상황", title: "나의 진행 상황", score: "점수", streak: "연속 일수", daily: "오늘의 도전", solve: "오늘 문제 풀기", done: "✓ 오늘 완료", path: "학습 경로", l1: "레벨 1: 기초", l2: "레벨 2: 구성 요소", l3: "레벨 3: 문제 해결", friends: "친구", none: "아직 친구가 없습니다. 결과를 보내세요. 친구가 결과를 보내면 여기에서 링크를 여세요.", you: "나", name: "이름", share: "내 결과 공유", app: "Cronoff 공유", close: "닫기", copied: "링크를 복사했습니다", manual: "이 링크를 복사하세요:", bad: "결과 링크가 손상되었습니다.", msg: "내 Cronoff 점수: {s}, 연속 {k}일. 이길 수 있나요?", appMsg: "Cronoff: 브라우저에서 코드를 실행하세요.", days: "{k}일", on: "{d} 기준", ask: "{n} 님을 친구에 추가할까요?", add: "추가", no: "나중에", load: "불러오지 못했습니다. 한 번 연결하면 이후에는 오프라인에서도 작동합니다." }
  };
  function lang() { var c = window.CronoffI18n && window.CronoffI18n.lang; return STR.hasOwnProperty(c) ? c : "en"; }
  // Lesson titles exist in every interface language; challenge titles only in English and Hebrew.
  function lessonLang() { return ["he", "ar", "fa", "es", "fr", "de", "it", "pt", "nl", "pl", "ru", "uk", "tr", "hi", "id", "vi", "zh", "ja", "ko"].indexOf(lang()) >= 0 ? lang() : "en"; }
  function challengeLang() { return lang() === "he" ? "he" : "en"; }
  function t(k, v) { return STR[lang()][k].replace(/\{(\w)\}/g, function (m, x) { return v[x]; }); }
  // Everything read back from storage is checked: it can come from a damaged save or an edited backup file.
  var DATE = /^\d{4}-\d\d-\d\d$/;
  function obj(v) { return v && typeof v === "object" && !Array.isArray(v) ? v : {}; }
  function pick(v, ok) { var o = obj(v), r = {}; Object.keys(o).forEach(function (k) { if (ok(k, o[k])) r[k] = o[k]; }); return r; }
  function count(x) { return Number.isInteger(x) && x >= 0 && x < 1e6; }
  function cleanName(x) { return typeof x === "string" ? x.replace(/[\u0000-\u001f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, "").trim().slice(0, 24) : ""; }
  function friend(o) {
    o = obj(o);
    var n = cleanName(o.n);
    return n && count(o.s) && count(o.k) && typeof o.d === "string" && DATE.test(o.d) ? { n: n, s: o.s, k: o.k, d: o.d } : null;
  }
  function read(key) { try { return obj(JSON.parse(localStorage.getItem(key))); } catch (e) { return {}; } }
  function prog() {
    var p = read(PROG), stamp = function (k, v) { return typeof v === "number" && v > 0 && v < 8.64e15; };
    return { ls: pick(p.ls, stamp), ch: pick(p.ch, stamp) };
  }
  function meta() {
    var m = read(META), date = function (k) { return DATE.test(k); };
    return { days: pick(m.days, date), daily: pick(m.daily, date), friends: (Array.isArray(m.friends) ? m.friends : []).map(friend).filter(Boolean).slice(0, 10), name: typeof m.name === "string" ? m.name.slice(0, 24) : "" };
  }
  function save(m) { try { localStorage.setItem(META, JSON.stringify(m)); } catch (e) {} }
  function day(d) { d = d || new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
  var challenges = [], lessons = [], titles = {}, chTitles = {}, loaded = "";

  function getJson(u) { return fetch(u).then(function (r) { if (!r.ok) throw new Error(u); return r.json(); }); }
  function load() {
    var l = lessonLang(), c = challengeLang();
    if (loaded === l) return Promise.resolve();
    return Promise.all([getJson("lessons.json"), getJson("challenges.json"), getJson("lessons." + l + ".json"), getJson("challenges." + c + ".json")]).then(function (a) {
      lessons = a[0].lessons; challenges = a[1].challenges; titles = a[2]; chTitles = a[3]; loaded = l;
    });
  }
  // The same challenge for everyone on the same calendar date.
  function dailyId() { var d = new Date(); return challenges[Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5) % challenges.length].id; }
  function activeDays(m) {
    var p = prog(), set = Object.assign({}, m.days);
    [p.ls, p.ch].forEach(function (o) { Object.keys(o).forEach(function (id) { set[day(new Date(o[id]))] = 1; }); });
    return set;
  }
  function streak(m) {
    var set = activeDays(m), d = new Date(), n = 0;
    d.setHours(12, 0, 0, 0);
    if (!set[day(d)]) d.setDate(d.getDate() - 1);   // today is still open: yesterday keeps the streak alive
    while (set[day(d)]) { n++; d.setDate(d.getDate() - 1); }
    return n;
  }
  function score(m) {
    var p = prog(), pts = { easy: 20, medium: 30, hard: 50 };
    var s = Object.keys(p.ls).length * 10 + Object.keys(m.daily).length * 15;
    Object.keys(p.ch).forEach(function (id) { var c = challenges.find(function (x) { return x.id === id; }); if (c) s += pts[c.level] || 20; });
    return s;
  }
  window.addEventListener("cronoff-solved", function (e) {
    var m = meta(), today = day(), d = e.detail || {};
    m.days[today] = 1; save(m);
    load().then(function () { if (d.kind === "ch" && d.id === dailyId()) { var n = meta(); n.daily[today] = d.id; save(n); } if (dlg.open) draw(); }).catch(function () {});
  });

  /* ----- friend links: #vs=<base64url JSON> ----- */
  function pack(o) { return btoa(String.fromCharCode.apply(null, new TextEncoder().encode(JSON.stringify(o)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
  function unpack(s) {
    var f = friend(JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), function (c) { return c.charCodeAt(0); }))));
    if (!f) throw new Error("bad");
    return f;
  }
  var pending = null;   // a friend from a link, waiting for the person to accept
  function fromHash() {
    if (location.hash.indexOf("#vs=") !== 0 || location.hash.length > 600) return;
    var bad = false;
    try { pending = unpack(location.hash.slice(4)); } catch (e) { bad = true; }
    history.replaceState(null, "", location.pathname + location.search);
    open().then(function () { if (bad) note.textContent = t("bad"); });
  }
  function askFriend() {
    var f = pending, box = mk("div"), row = mk("div", null, "row");
    box.id = "pgAsk";
    var yes = button(t("add"), function () {
      var m = meta();
      m.friends = [f].concat(m.friends.filter(function (x) { return x.n !== f.n; })).slice(0, 10); save(m);
      pending = null; draw();
    }, "primary"); yes.id = "pgAdd";
    var no = button(t("no"), function () { pending = null; draw(); }); no.id = "pgNo";
    row.append(no, yes);
    box.append(mk("p", t("ask", { n: "\u2068" + f.n + "\u2069" }) + " " + t("score") + ": " + f.s + " · " + t("days", { k: f.k })), row);
    return box;
  }

  /* ----- the window ----- */
  function mk(tag, text, cls) { var e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; }
  function button(text, fn, cls) { var b = mk("button", text, cls); b.type = "button"; b.onclick = fn; return b; }
  var dlg = mk("dialog"), body = mk("div"), note = mk("p"), link = mk("input");
  dlg.id = "pgDlg"; note.id = "pgNote"; note.setAttribute("role", "status");
  link.id = "pgUrl"; link.readOnly = true; link.hidden = true; link.dir = "ltr";
  dlg.append(body, note, link);
  var css = mk("style", "#pgDlg .pgList{display:flex;flex-direction:column;gap:4px;max-height:30vh;overflow:auto}#pgDlg .pgList button{text-align:start}#pgDlg input{width:100%;box-sizing:border-box}#pgDlg h3{margin:12px 0 6px}");

  function send(text, url) {
    note.textContent = ""; link.hidden = true;
    var copy = function () {
      var manual = function () { note.textContent = t("manual"); link.value = url; link.hidden = false; link.select(); };
      if (!navigator.clipboard) return manual();
      navigator.clipboard.writeText(url).then(function () { note.textContent = t("copied"); }, manual);
    };
    if (navigator.share) navigator.share({ title: "Cronoff", text: text, url: url }).catch(function (e) { if (e.name !== "AbortError") copy(); });
    else copy();
  }
  function draw() {
    var m = meta(), s = score(m), k = streak(m), done = !!m.daily[day()], p = prog().ls;
    body.textContent = ""; dlg.dir = window.CronoffI18n && lang() !== "en" ? window.CronoffI18n.dir() : "ltr";
    var h = mk("h2", t("title"));
    var stats = mk("p", t("score") + ": " + s + " · " + t("streak") + ": " + k); stats.id = "pgStats";
    var id = dailyId(), daily = mk("div");
    daily.append(mk("h3", t("daily") + ": " + ((chTitles[id] || {}).title || id)));
    if (done) daily.append(mk("p", t("done")));
    var go = button(t("solve"), function () { dlg.close(); window.CronoffTests.openChallenge(id, "py"); }, "primary"); go.id = "pgDaily"; daily.append(go);
    if (pending) body.append(h, askFriend(), stats, daily, mk("h3", t("path")));
    else body.append(h, stats, daily, mk("h3", t("path")));
    var list = mk("div", null, "pgList"); list.id = "pgPath";
    [[0, 8, "l1"], [8, 18, "l2"], [18, lessons.length, "l3"]].forEach(function (g) {
      var part = lessons.slice(g[0], g[1]);
      if (!part.length) return;
      list.append(mk("strong", t(g[2]) + " (" + part.filter(function (l) { return p[l.id]; }).length + "/" + part.length + ")"));
      part.forEach(function (l) { list.append(button((p[l.id] ? "✓ " : "") + ((titles[l.id] || {}).title || l.id), function () { dlg.close(); window.CronoffTests.openLesson(l.id); })); });
    });
    body.append(list, mk("h3", t("friends")));
    var rows = m.friends.concat([{ n: t("you"), s: s, k: k }]).sort(function (a, b) { return b.s - a.s; });
    if (!m.friends.length) body.append(mk("p", t("none")));
    var board = mk("ol"); board.id = "pgBoard";
    rows.forEach(function (f) { var li = mk("li"), who = mk("bdi", f.n); li.append(who, " · " + f.s + " · " + t("days", { k: f.k }) + (f.d ? " · " + t("on", { d: f.d }) : "")); board.append(li); });
    body.append(board);
    var name = mk("input"); name.id = "pgName"; name.maxLength = 24; name.value = m.name; name.placeholder = t("name"); name.setAttribute("aria-label", t("name")); name.dir = "auto";
    name.oninput = function () { var n = meta(); n.name = name.value; save(n); };
    var row = mk("div", null, "row");
    var res = button(t("share"), function () {
      var who = name.value.trim() || "?";
      send(t("msg", { s: s, k: k }), LIVE + "#vs=" + pack({ n: who, s: s, k: k, d: day() }));
    }, "primary"); res.id = "pgShare";
    var app = button(t("app"), function () { send(t("appMsg"), LIVE); }); app.id = "pgApp";
    row.append(button(t("close"), function () { dlg.close(); }), app, res);
    body.append(name, row);
  }
  function open() {
    note.textContent = ""; link.hidden = true;
    if (!dlg.open) { body.textContent = ""; dlg.showModal(); }
    return load().then(draw).catch(function (e) { console.warn(e); body.textContent = ""; body.append(mk("p", t("load")), button(t("close"), function () { dlg.close(); })); });
  }

  var after = document.getElementById("chBtn");
  if (!after) return;
  var btn = button(t("btn"), open); btn.id = "pgBtn";
  after.after(btn);
  document.head.append(css); document.body.append(dlg);
  if (window.CronoffI18n) window.CronoffI18n.onChange(function () { btn.textContent = t("btn"); if (dlg.open) open(); });
  window.addEventListener("hashchange", fromHash);
  fromHash();
})();
