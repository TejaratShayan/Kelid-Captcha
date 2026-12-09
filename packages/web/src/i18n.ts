export type BuiltInLocale = 'fa' | 'en' | 'ar' | 'tr' | 'de' | 'fr' | 'es' | 'ru' | 'zh';
export type Locale = BuiltInLocale | (string & {});

export interface Messages {
  title: string;
  loading: string;
  solving: string;
  confirm: string;
  refresh: string;
  retry: string;
  verified: string;
  wrong: string;
  expired: string;
  help: string;
  imageAlt: string;
  error: string;
  tooMany: string;
  slider: { text: string; handle: string; role: string; position: string; keys: string };
  rotate: { text: string; handle: string; left: string; right: string };
  icons: { text: string; stage: string; progress: string; undo: string; keys: string };
  link: { progress: string; first: string; second: string; reset: string };
  swap: { text: string; stage: string; keys: string };
  pair: { text: string; stage: string; keys: string };
  shadow: { text: string; stage: string; keys: string };
}

export const MESSAGES: Record<BuiltInLocale, Messages> = {
  en: {
    title: 'Security check',
    loading: 'Loading a new puzzle…',
    solving: 'Checking…',
    confirm: 'Confirm',
    refresh: 'Another puzzle',
    retry: 'Try again',
    verified: 'Verified',
    wrong: 'That was not right; a new puzzle has been loaded.',
    expired: 'This puzzle timed out; a fresh one has been loaded for you.',
    help: 'If the puzzle is hard for you, tap "Another puzzle".',
    imageAlt: 'Security check puzzle picture',
    error: 'The security check could not be loaded.',
    tooMany: 'Too many requests. Try again in {seconds} s.',
    slider: {
      text: 'Drag the piece onto the matching spot in the picture. Several holes look alike; only one fits exactly.',
      handle: 'Puzzle piece',
      role: 'draggable piece',
      position: 'position {x}, {y}',
      keys: 'Move the piece in any direction with the arrow keys (Shift for bigger steps) and press Enter to confirm.',
    },
    rotate: {
      text: 'Turn the picture upright: sky on top, ground below. Drag it or use the buttons.',
      handle: 'Picture rotation',
      left: 'Turn left',
      right: 'Turn right',
    },
    icons: {
      text: 'Tap the shapes in the order shown in the strip at the top of the picture.',
      stage: 'Picture with shapes',
      progress: '{done} of {count} shapes chosen',
      undo: 'Undo last',
      keys: 'Use the arrow keys to move the marker and Enter or Space to tap.',
    },
    link: {
      progress: '{done} of {count} points chosen',
      first: 'choose the first point',
      second: 'now choose the second point',
      reset: 'Start again',
    },
    swap: {
      text: 'In this picture two tiles have traded places. Tap both of them, or drag one onto the other.',
      stage: 'Picture cut into tiles',
      keys: 'Use the arrow keys to move from tile to tile, Enter or Space to choose and Backspace to undo the last choice.',
    },
    pair: {
      text: 'Find the two shapes that are exactly alike: the same shape facing the same way; only their colour differs. A shape that is turned or flipped is not a match. Tap both, or drag from one to the other.',
      stage: 'Picture with shapes',
      keys: 'Use the arrow keys to move the marker, Enter or Space to choose and Backspace to undo the last choice.',
    },
    shadow: {
      text: 'Drag the object that fits the dark silhouette onto it, or tap the object first and then the silhouette.',
      stage: 'Picture with a silhouette and objects',
      keys: 'Use the arrow keys to move the marker; press Enter or Space on the object, then on the silhouette. Backspace undoes the last choice.',
    },
  },
  fa: {
    title: 'تأیید امنیتی',
    loading: 'در حال دریافت پازل تازه…',
    solving: 'در حال بررسی…',
    confirm: 'تأیید',
    refresh: 'پازل دیگر',
    retry: 'تلاش دوباره',
    verified: 'تأیید شد',
    wrong: 'پاسخ درست نبود؛ پازل تازه‌ای آمده است.',
    expired: 'زمان این پازل تمام شد؛ یک پازل تازه برایتان آمد.',
    help: 'اگر حل پازل برایتان دشوار است، «پازل دیگر» را بزنید.',
    imageAlt: 'تصویر پازل تأیید امنیتی',
    error: 'بارگذاری تأیید امنیتی ممکن نشد.',
    tooMany: 'درخواست‌ها زیاد است. {seconds} ثانیه‌ی دیگر دوباره تلاش کنید.',
    slider: {
      text: 'قطعه را بکشید و روی همان جای خالیِ هم‌شکلِ آن در تصویر رها کنید. چند جای خالی شبیه هم هست و فقط یکی درست است.',
      handle: 'قطعه‌ی پازل',
      role: 'قطعه‌ی قابل کشیدن',
      position: 'موقعیت {x} و {y}',
      keys: 'با کلیدهای جهت‌دار قطعه را به هر سو ببرید (با Shift گام بزرگ‌تر) و با Enter تأیید کنید.',
    },
    rotate: {
      text: 'تصویر را بچرخانید تا راست بایستد: آسمان بالا و زمین پایین. می‌توانید آن را بکشید یا از دکمه‌ها استفاده کنید.',
      handle: 'چرخش تصویر',
      left: 'چرخش به چپ',
      right: 'چرخش به راست',
    },
    icons: {
      text: 'شکل‌ها را به همان ترتیبی که در نوار بالای تصویر آمده است لمس کنید.',
      stage: 'تصویر شکل‌ها',
      progress: '{done} از {count} شکل انتخاب شد',
      undo: 'برگرداندن آخری',
      keys: 'با کلیدهای جهت‌دار نشانه را حرکت دهید و با Enter یا فاصله لمس کنید.',
    },
    link: {
      progress: '{done} از {count} نقطه انتخاب شد',
      first: 'نقطه‌ی اول را انتخاب کنید',
      second: 'حالا نقطه‌ی دوم را انتخاب کنید',
      reset: 'شروع دوباره',
    },
    swap: {
      text: 'در این تصویر جای دو تکه با هم عوض شده است. هر دو تکه را لمس کنید، یا یکی را روی دیگری بکشید.',
      stage: 'تصویر تکه‌تکه',
      keys: 'با کلیدهای جهت‌دار از تکه‌ای به تکه‌ی دیگر بروید، با Enter یا فاصله انتخاب کنید و با Backspace انتخاب آخر را بردارید.',
    },
    pair: {
      text: 'دو شکلی را پیدا کنید که دقیقاً مثل هم‌اند: همان شکل و همان جهت، فقط رنگشان فرق دارد. شکلی که چرخیده یا برعکس است جفت حساب نمی‌شود. هر دو را لمس کنید، یا از یکی تا دیگری بکشید.',
      stage: 'تصویر شکل‌ها',
      keys: 'با کلیدهای جهت‌دار نشانه را حرکت دهید، با Enter یا فاصله انتخاب کنید و با Backspace انتخاب آخر را بردارید.',
    },
    shadow: {
      text: 'شیئی را که با سایه‌ی تیره جور است روی همان سایه بکشید؛ یا اول شیء و سپس سایه را لمس کنید.',
      stage: 'تصویر سایه و شیءها',
      keys: 'با کلیدهای جهت‌دار نشانه را حرکت دهید؛ نخست روی شیء و بعد روی سایه Enter یا فاصله بزنید. Backspace انتخاب آخر را برمی‌دارد.',
    },
  },
  ar: {
    title: 'تحقق أمني',
    loading: 'جارٍ تحميل لغز جديد…',
    solving: 'جارٍ التحقق…',
    confirm: 'تأكيد',
    refresh: 'لغز آخر',
    retry: 'حاول مجدداً',
    verified: 'تم التحقق',
    wrong: 'الإجابة غير صحيحة؛ تم تحميل لغز جديد.',
    expired: 'انتهت مهلة هذا اللغز؛ تم تحميل لغز جديد لك.',
    help: 'إذا كان اللغز صعباً، اضغط على «لغز آخر».',
    imageAlt: 'صورة لغز التحقق الأمني',
    error: 'تعذّر تحميل التحقق الأمني.',
    tooMany: 'طلبات كثيرة جداً. حاول مرة أخرى خلال {seconds} ثانية.',
    slider: {
      text: 'اسحب القطعة وأفلتها في المكان المطابق لها في الصورة. توجد عدة فتحات متشابهة وواحدة فقط تطابقها.',
      handle: 'قطعة اللغز',
      role: 'قطعة قابلة للسحب',
      position: 'الموضع {x}، {y}',
      keys: 'حرّك القطعة بمفاتيح الأسهم (مع Shift لخطوات أكبر) واضغط Enter للتأكيد.',
    },
    rotate: {
      text: 'أدر الصورة حتى تستقيم: السماء في الأعلى والأرض في الأسفل. اسحبها أو استخدم الأزرار.',
      handle: 'تدوير الصورة',
      left: 'تدوير لليسار',
      right: 'تدوير لليمين',
    },
    icons: {
      text: 'اضغط على الأشكال بنفس الترتيب الظاهر في الشريط أعلى الصورة.',
      stage: 'صورة الأشكال',
      progress: 'تم اختيار {done} من {count} أشكال',
      undo: 'تراجع عن الأخير',
      keys: 'استخدم مفاتيح الأسهم لتحريك المؤشر وEnter أو المسافة للاختيار.',
    },
    link: {
      progress: 'تم اختيار {done} من {count} نقطتين',
      first: 'اختر النقطة الأولى',
      second: 'الآن اختر النقطة الثانية',
      reset: 'ابدأ من جديد',
    },
    swap: {
      text: 'تبدّل مكان قطعتين في هذه الصورة. اضغط عليهما أو اسحب إحداهما فوق الأخرى.',
      stage: 'صورة مقسّمة إلى مربعات',
      keys: 'استخدم مفاتيح الأسهم للتنقل بين المربعات وEnter أو المسافة للاختيار وBackspace للتراجع.',
    },
    pair: {
      text: 'ابحث عن الشكلين المتطابقين تماماً في الشكل والاتجاه بغضّ النظر عن اللون. اضغط عليهما أو اسحب من أحدهما للآخر.',
      stage: 'صورة الأشكال',
      keys: 'استخدم مفاتيح الأسهم لتحريك المؤشر وEnter أو المسافة للاختيار وBackspace للتراجع.',
    },
    shadow: {
      text: 'اسحب الشكل الذي يطابق الظل الداكن فوقه؛ أو اضغط على الشكل أولاً ثم على الظل.',
      stage: 'صورة الظل والأشكال',
      keys: 'استخدم مفاتيح الأسهم لتحريك المؤشر؛ اضغط Enter أو المسافة على الشكل ثم على الظل. Backspace للتراجع.',
    },
  },
  tr: {
    title: 'Güvenlik doğrulaması',
    loading: 'Yeni bulmaca yükleniyor…',
    solving: 'Kontrol ediliyor…',
    confirm: 'Onayla',
    refresh: 'Başka bulmaca',
    retry: 'Tekrar dene',
    verified: 'Doğrulandı',
    wrong: 'Yanıt doğru değildi; yeni bir bulmaca yüklendi.',
    expired: 'Bu bulmacanın süresi doldu; yeni bir bulmaca yüklendi.',
    help: 'Bulmaca zor geldiyse «Başka bulmaca» düğmesine dokunun.',
    imageAlt: 'Güvenlik doğrulaması bulmaca görseli',
    error: 'Güvenlik doğrulaması yüklenemedi.',
    tooMany: 'Çok fazla istek. {seconds} sn sonra tekrar deneyin.',
    slider: {
      text: 'Parçayı sürükleyip resimdeki eşleşen boşluğa bırakın. Birkaç boşluk benzer görünür; yalnızca biri tam uyar.',
      handle: 'Bulmaca parçası',
      role: 'sürüklenebilir parça',
      position: 'konum {x}, {y}',
      keys: 'Ok tuşlarıyla parçayı hareket ettirin (daha büyük adımlar için Shift) ve onaylamak için Enter tuşuna basın.',
    },
    rotate: {
      text: 'Resmi dik konuma getirin: gökyüzü üstte, zemin altta. Sürükleyin veya düğmeleri kullanın.',
      handle: 'Resim döndürme',
      left: 'Sola döndür',
      right: 'Sağa döndür',
    },
    icons: {
      text: 'Şekillere resmin üst şeridinde gösterilen sırayla dokunun.',
      stage: 'Şekilli resim',
      progress: '{count} şekilden {done} tanesi seçildi',
      undo: 'Sonuncuyu geri al',
      keys: 'İşaretçiyi hareket ettirmek için ok tuşlarını, dokunmak için Enter veya Boşluk tuşunu kullanın.',
    },
    link: {
      progress: '{count} noktadan {done} tanesi seçildi',
      first: 'ilk noktayı seçin',
      second: 'şimdi ikinci noktayı seçin',
      reset: 'Baştan başla',
    },
    swap: {
      text: 'Bu resimde iki kare yer değiştirmiş. İkisine de dokunun veya birini diğerinin üzerine sürükleyin.',
      stage: 'Karelere bölünmüş resim',
      keys: 'Kareler arasında gezinmek için ok tuşlarını, seçmek için Enter/Boşluk, geri almak için Backspace kullanın.',
    },
    pair: {
      text: 'Aynı şekil ve yöne sahip tıpatıp aynı iki şekli bulun (renkleri farklı olabilir). İkisine de dokunun veya birinden diğerine sürükleyin.',
      stage: 'Şekilli resim',
      keys: 'İşaretçiyi hareket ettirmek için ok tuşlarını, seçmek için Enter/Boşluk, geri almak için Backspace kullanın.',
    },
    shadow: {
      text: 'Koyu gölgeye uyan nesneyi üzerine sürükleyin veya önce nesneye sonra gölgeye dokunun.',
      stage: 'Gölge ve nesneler resmi',
      keys: 'Ok tuşlarıyla işaretçiyi hareket ettirin; önce nesnede sonra gölgede Enter/Boşluk basın. Backspace geri alır.',
    },
  },
  de: {
    title: 'Sicherheitsprüfung',
    loading: 'Neues Rätsel wird geladen…',
    solving: 'Wird geprüft…',
    confirm: 'Bestätigen',
    refresh: 'Anderes Rätsel',
    retry: 'Erneut versuchen',
    verified: 'Bestätigt',
    wrong: 'Das war nicht richtig; ein neues Rätsel wurde geladen.',
    expired: 'Dieses Rätsel ist abgelaufen; ein neues wurde geladen.',
    help: 'Wenn das Rätsel schwierig ist, tippe auf „Anderes Rätsel“.',
    imageAlt: 'Bild der Sicherheitsprüfung',
    error: 'Die Sicherheitsprüfung konnte nicht geladen werden.',
    tooMany: 'Zu viele Anfragen. Bitte in {seconds} s erneut versuchen.',
    slider: {
      text: 'Ziehe das Teil auf die passende Stelle im Bild. Mehrere Lücken sehen ähnlich aus; nur eine passt genau.',
      handle: 'Puzzleteil',
      role: 'ziehbares Teil',
      position: 'Position {x}, {y}',
      keys: 'Bewege das Teil mit den Pfeiltasten (Shift für größere Schritte) und bestätige mit Enter.',
    },
    rotate: {
      text: 'Drehe das Bild aufrecht: Himmel oben, Boden unten. Ziehe es oder nutze die Schaltflächen.',
      handle: 'Bilddrehung',
      left: 'Nach links',
      right: 'Nach rechts',
    },
    icons: {
      text: 'Tippe die Formen in der Reihenfolge an, die oben im Streifen angezeigt wird.',
      stage: 'Bild mit Formen',
      progress: '{done} von {count} Formen gewählt',
      undo: 'Rückgängig',
      keys: 'Bewege den Marker mit den Pfeiltasten und tippe mit Enter oder Leertaste.',
    },
    link: {
      progress: '{done} von {count} Punkten gewählt',
      first: 'ersten Punkt wählen',
      second: 'jetzt zweiten Punkt wählen',
      reset: 'Neu beginnen',
    },
    swap: {
      text: 'In diesem Bild wurden zwei Kacheln vertauscht. Tippe beide an oder ziehe eine auf die andere.',
      stage: 'Bild in Kacheln',
      keys: 'Mit Pfeiltasten von Kachel zu Kachel bewegen, mit Enter/Leertaste wählen, mit Backspace rückgängig.',
    },
    pair: {
      text: 'Finde die beiden identischen Formen mit gleicher Ausrichtung (die Farbe darf abweichen). Tippe beide an oder ziehe zwischen ihnen.',
      stage: 'Bild mit Formen',
      keys: 'Mit Pfeiltasten bewegen, mit Enter/Leertaste wählen und mit Backspace rückgängig machen.',
    },
    shadow: {
      text: 'Ziehe das passende Objekt auf die dunkle Silhouette oder tippe zuerst das Objekt und dann die Silhouette an.',
      stage: 'Bild mit Silhouette und Objekten',
      keys: 'Marker mit Pfeiltasten bewegen; Enter/Leertaste auf Objekt, dann auf Silhouette. Backspace macht rückgängig.',
    },
  },
  fr: {
    title: 'Vérification de sécurité',
    loading: 'Chargement d’un nouveau puzzle…',
    solving: 'Vérification…',
    confirm: 'Confirmer',
    refresh: 'Autre puzzle',
    retry: 'Réessayer',
    verified: 'Vérifié',
    wrong: 'Ce n’était pas correct ; un nouveau puzzle a été chargé.',
    expired: 'Ce puzzle a expiré ; un nouveau a été chargé.',
    help: 'Si le puzzle est difficile, appuyez sur « Autre puzzle ».',
    imageAlt: 'Image du puzzle de sécurité',
    error: 'Impossible de charger la vérification de sécurité.',
    tooMany: 'Trop de requêtes. Réessayez dans {seconds} s.',
    slider: {
      text: 'Glissez la pièce sur l’emplacement correspondant dans l’image. Plusieurs trous se ressemblent ; un seul correspond.',
      handle: 'Pièce du puzzle',
      role: 'pièce déplaçable',
      position: 'position {x}, {y}',
      keys: 'Déplacez la pièce avec les flèches (Maj pour de plus grands pas) et appuyez sur Entrée pour confirmer.',
    },
    rotate: {
      text: 'Remettez l’image droite : ciel en haut, sol en bas. Faites-la glisser ou utilisez les boutons.',
      handle: 'Rotation de l’image',
      left: 'Tourner à gauche',
      right: 'Tourner à droite',
    },
    icons: {
      text: 'Touchez les formes dans l’ordre indiqué dans le bandeau en haut de l’image.',
      stage: 'Image avec formes',
      progress: '{done} sur {count} formes choisies',
      undo: 'Annuler le dernier',
      keys: 'Utilisez les flèches pour déplacer le repère et Entrée ou Espace pour toucher.',
    },
    link: {
      progress: '{done} sur {count} points choisis',
      first: 'choisissez le premier point',
      second: 'choisissez maintenant le second point',
      reset: 'Recommencer',
    },
    swap: {
      text: 'Deux tuiles ont été échangées dans cette image. Touchez-les toutes les deux ou glissez l’une sur l’autre.',
      stage: 'Image découpée en tuiles',
      keys: 'Utilisez les flèches pour naviguer entre les tuiles, Entrée/Espace pour choisir, Retour arrière pour annuler.',
    },
    pair: {
      text: 'Trouvez les deux formes strictement identiques (même forme et même orientation, couleur libre). Touchez-les ou glissez de l’une à l’autre.',
      stage: 'Image avec formes',
      keys: 'Déplacez le repère avec les flèches, Entrée/Espace pour choisir et Retour arrière pour annuler.',
    },
    shadow: {
      text: 'Glissez l’objet correspondant sur la silhouette sombre, ou touchez d’abord l’objet puis la silhouette.',
      stage: 'Image avec silhouette et objets',
      keys: 'Déplacez le repère avec les flèches ; Entrée/Espace sur l’objet puis sur la silhouette. Retour arrière annule.',
    },
  },
  es: {
    title: 'Verificación de seguridad',
    loading: 'Cargando un nuevo rompecabezas…',
    solving: 'Comprobando…',
    confirm: 'Confirmar',
    refresh: 'Otro rompecabezas',
    retry: 'Intentar de nuevo',
    verified: 'Verificado',
    wrong: 'No fue correcto; se ha cargado un nuevo rompecabezas.',
    expired: 'Este rompecabezas caducó; se ha cargado uno nuevo.',
    help: 'Si te resulta difícil, pulsa «Otro rompecabezas».',
    imageAlt: 'Imagen del rompecabezas de seguridad',
    error: 'No se pudo cargar la verificación de seguridad.',
    tooMany: 'Demasiadas solicitudes. Inténtalo de nuevo en {seconds} s.',
    slider: {
      text: 'Arrastra la pieza hasta el hueco que encaja exactamente en la imagen. Hay varios parecidos; solo uno coincide.',
      handle: 'Pieza del rompecabezas',
      role: 'pieza arrastrable',
      position: 'posición {x}, {y}',
      keys: 'Mueve la pieza con las flechas (Shift para pasos mayores) y pulsa Enter para confirmar.',
    },
    rotate: {
      text: 'Gira la imagen hasta dejarla derecha: cielo arriba y suelo abajo. Arrástrala o usa los botones.',
      handle: 'Rotación de la imagen',
      left: 'Girar izquierda',
      right: 'Girar derecha',
    },
    icons: {
      text: 'Toca las formas en el orden que aparece en la franja superior de la imagen.',
      stage: 'Imagen con formas',
      progress: '{done} de {count} formas elegidas',
      undo: 'Deshacer última',
      keys: 'Usa las flechas para mover el marcador y Enter o Espacio para tocar.',
    },
    link: {
      progress: '{done} de {count} puntos elegidos',
      first: 'elige el primer punto',
      second: 'ahora elige el segundo punto',
      reset: 'Empezar de nuevo',
    },
    swap: {
      text: 'Dos piezas han intercambiado su lugar en esta imagen. Toca ambas o arrastra una sobre la otra.',
      stage: 'Imagen dividida en piezas',
      keys: 'Usa las flechas para moverte entre piezas, Enter/Espacio para elegir y Retroceso para deshacer.',
    },
    pair: {
      text: 'Encuentra las dos formas idénticas en forma y orientación (solo cambia el color). Toca ambas o arrastra de una a otra.',
      stage: 'Imagen con formas',
      keys: 'Mueve el marcador con las flechas, Enter/Espacio para elegir y Retroceso para deshacer.',
    },
    shadow: {
      text: 'Arrastra el objeto que encaja sobre la silueta oscura, o toca primero el objeto y después la silueta.',
      stage: 'Imagen con silueta y objetos',
      keys: 'Mueve el marcador con las flechas; pulsa Enter/Espacio en el objeto y luego en la silueta. Retroceso deshace.',
    },
  },
  ru: {
    title: 'Проверка безопасности',
    loading: 'Загрузка новой головоломки…',
    solving: 'Проверка…',
    confirm: 'Подтвердить',
    refresh: 'Другая головоломка',
    retry: 'Попробовать снова',
    verified: 'Подтверждено',
    wrong: 'Ответ неверный; загружена новая головоломка.',
    expired: 'Время истекло; загружена новая головоломка.',
    help: 'Если задание сложное, нажмите «Другая головоломка».',
    imageAlt: 'Изображение проверки безопасности',
    error: 'Не удалось загрузить проверку безопасности.',
    tooMany: 'Слишком много запросов. Повторите через {seconds} с.',
    slider: {
      text: 'Перетащите фрагмент в подходящее отверстие на картинке. Несколько отверстий похожи, но подходит только одно.',
      handle: 'Фрагмент головоломки',
      role: 'перетаскиваемый фрагмент',
      position: 'позиция {x}, {y}',
      keys: 'Перемещайте фрагмент стрелками (Shift — больший шаг) и нажмите Enter для подтверждения.',
    },
    rotate: {
      text: 'Поверните картинку правильно: небо сверху, земля снизу. Потяните её или используйте кнопки.',
      handle: 'Поворот изображения',
      left: 'Влево',
      right: 'Вправо',
    },
    icons: {
      text: 'Нажмите на фигуры в том порядке, который показан на полосе сверху.',
      stage: 'Картинка с фигурами',
      progress: 'Выбрано {done} из {count} фигур',
      undo: 'Отменить',
      keys: 'Перемещайте курсор стрелками и нажимайте Enter или Пробел для выбора.',
    },
    link: {
      progress: 'Выбрано {done} из {count} точек',
      first: 'выберите первую точку',
      second: 'теперь выберите вторую точку',
      reset: 'Начать заново',
    },
    swap: {
      text: 'На этой картинке две плитки поменялись местами. Нажмите на обе или перетащите одну на другую.',
      stage: 'Картинка из плиток',
      keys: 'Перемещайтесь стрелками, выбирайте Enter/Пробел, отменяйте клавишей Backspace.',
    },
    pair: {
      text: 'Найдите две одинаковые фигуры с одинаковым поворотом (цвет может отличаться). Нажмите на обе или протяните от одной к другой.',
      stage: 'Картинка с фигурами',
      keys: 'Перемещайте курсор стрелками, выбирайте Enter/Пробел, отменяйте Backspace.',
    },
    shadow: {
      text: 'Перетащите подходящий объект на тёмный силуэт или нажмите сначала на объект, затем на силуэт.',
      stage: 'Картинка с силуэтом и объектами',
      keys: 'Перемещайте курсор стрелками; Enter/Пробел на объекте, затем на силуэте. Backspace отменяет выбор.',
    },
  },
  zh: {
    title: '安全验证',
    loading: '正在加载新拼图…',
    solving: '正在验证…',
    confirm: '确认',
    refresh: '换一张',
    retry: '重试',
    verified: '已验证',
    wrong: '答案不正确，已加载新拼图。',
    expired: '拼图已过期，已为您加载新拼图。',
    help: '如果觉得困难，可以点击“换一张”。',
    imageAlt: '安全验证拼图图片',
    error: '无法加载安全验证。',
    tooMany: '请求过多，请在 {seconds} 秒后重试。',
    slider: {
      text: '将拼图块拖动到图片中完全匹配的空缺处。有几个相似的空缺，只有一个完全契合。',
      handle: '拼图块',
      role: '可拖动拼图块',
      position: '位置 {x}, {y}',
      keys: '使用方向键移动拼图块（按住 Shift 步长更大），按 Enter 确认。',
    },
    rotate: {
      text: '将图片旋转至正向：天空在上，地面在下。可拖动旋转或使用按钮。',
      handle: '旋转图片',
      left: '向左旋转',
      right: '向右旋转',
    },
    icons: {
      text: '按图片顶部提示条中显示的顺序依次点击对应图形。',
      stage: '图形图片',
      progress: '已选择 {done} / {count} 个图形',
      undo: '撤销上一个',
      keys: '使用方向键移动光标，按 Enter 或空格键点击。',
    },
    link: {
      progress: '已选择 {done} / {count} 个点',
      first: '请选择第一个点',
      second: '现在请选择第二个点',
      reset: '重新开始',
    },
    swap: {
      text: '图片中有两个图块互换了位置。请依次点击这两个图块，或将一个拖到另一个上。',
      stage: '分块图片',
      keys: '使用方向键在图块间移动，Enter/空格键选择，Backspace 撤销。',
    },
    pair: {
      text: '找出形状和朝向完全相同的两个图形（颜色可以不同）。点击两者或从其中一个拖向另一个。',
      stage: '图形图片',
      keys: '使用方向键移动光标，Enter/空格键选择，Backspace 撤销。',
    },
    shadow: {
      text: '将与深色剪影匹配的物体拖到剪影上，或先点击物体再点击剪影。',
      stage: '剪影与物体图片',
      keys: '使用方向键移动光标，先在物体上按 Enter/空格，再在剪影上按 Enter/空格。Backspace 撤销。',
    },
  },
};

const CUSTOM_LOCALES = new Map<string, { messages: Messages; dir: 'ltr' | 'rtl' }>();
const RTL_LOCALES = new Set<string>(['fa', 'ar', 'he', 'ur']);

/**
 * Registers a custom language pack (merges missing keys from English) so applications can add
 * any locale (`tr`, `de`, `fr`, ...) without forking `@kelid/web`.
 */
export function registerLocale(
  code: string,
  overrides: MessageOverrides,
  dir: 'ltr' | 'rtl' = 'ltr',
): void {
  const key = code.trim().toLowerCase();
  if (key === '') return;
  CUSTOM_LOCALES.set(key, { messages: resolveMessages('en', overrides), dir });
  if (dir === 'rtl') RTL_LOCALES.add(key);
  else RTL_LOCALES.delete(key);
}

/** Layout direction for a locale (`rtl` for Persian, Arabic, or any registered RTL locale). */
export function localeDirection(locale: Locale): 'ltr' | 'rtl' {
  const key = locale.toLowerCase();
  const custom = CUSTOM_LOCALES.get(key);
  if (custom !== undefined) return custom.dir;
  return RTL_LOCALES.has(key) ? 'rtl' : 'ltr';
}

export type MessageOverrides = {
  [K in keyof Messages]?: Messages[K] extends string ? string : Partial<Messages[K]>;
};

/** Merges overrides into the built-in or registered texts of a locale (shallow per group). */
export function resolveMessages(locale: Locale, overrides: MessageOverrides = {}): Messages {
  const key = locale.toLowerCase();
  const base =
    CUSTOM_LOCALES.get(key)?.messages ??
    (key in MESSAGES ? MESSAGES[key as BuiltInLocale] : MESSAGES.en);
  const out: Record<string, unknown> = { ...base };
  for (const [entryKey, value] of Object.entries(overrides)) {
    const original = (base as unknown as Record<string, unknown>)[entryKey];
    out[entryKey] =
      typeof original === 'object' && original !== null && typeof value === 'object'
        ? { ...original, ...value }
        : value;
  }
  return out as unknown as Messages;
}

/** `{name}` placeholders. */
export function format(text: string, values: Record<string, string | number> = {}): string {
  return text.replace(/\{(\w+)\}/g, (_, name: string) => String(values[name] ?? `{${name}}`));
}

/** All locale codes currently available (built-in + registered via `registerLocale`). */
export function supportedLocales(): string[] {
  return [...new Set([...Object.keys(MESSAGES), ...CUSTOM_LOCALES.keys()])];
}

/** The locale to use: an explicit one, else the page language, else English. */
export function detectLocale(
  explicit: string | null | undefined,
  lang: string | undefined,
): Locale {
  const wanted = (explicit ?? lang ?? '').trim().toLowerCase();
  if (wanted === '') return 'en';
  const primary = wanted.split('-')[0] ?? wanted;
  if (CUSTOM_LOCALES.has(wanted)) return wanted;
  if (CUSTOM_LOCALES.has(primary)) return primary;
  if (primary in MESSAGES) return primary as BuiltInLocale;
  return 'en';
}
