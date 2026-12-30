const sections = [
    [
        'geofile-installation-status',
        [
            [
                "Статус установки и повторные загрузки",
                "В настройках подписки откройте сообщения для пользователей и заполните «Статус установки геофайлов». Например, «Геофайлы устанавливаются в фоне». Включите показ сообщений и сохраните. Пустое поле оставляет загрузку тихой. При выдаче новой версии DAT панель один раз отправляет текст через announce в Happ и INCY. Локации остаются в подписке. Объявление, предупреждение о лимите или правило до окончания имеют приоритет. У внешнего сквада со своими сообщениями настройте текст отдельно. Повторный запрос той же версии уже не содержит этого статуса. Момент скрытия определяет приложение. Панель не получает подтверждение установки. Смена даты больше не меняет ссылки на подписанные DAT. После перехода со старого формата возможна одна загрузка. Поиск флагов принимает названия на языках браузера, коды стран и эмодзи."
            ],
            [
                "Installation status and repeat downloads",
                "Open the custom remarks in Subscription settings. Enable remarks, enter a geofile installation status such as “Installing geofiles in the background” and save. Leave it empty for silent downloads. Happ and INCY receive the announcement once with a new DAT revision. Locations remain available. Existing announcements, traffic warnings and active expiry rules take precedence. External squads with overrides need their own text. Subsequent requests for the same revision omit the status. The app controls when it disappears and does not report installation to the panel. Signed DAT links stay stable across date changes. Migration may cause one download. Search for flags using country names in browser-supported languages, country codes or emoji."
            ],
            [
                "وضعیت نصب و دانلود مجدد",
                "در تنظیمات اشتراک بخش پیام‌های سفارشی را باز کنید. نمایش پیام‌ها را فعال کنید، متن وضعیت نصب فایل‌های جغرافیایی را وارد و ذخیره کنید. برای نصب بی‌صدا آن را خالی بگذارید. Happ و INCY با هر نسخه جدید DAT یک بار پیام announce را دریافت می‌کنند. فهرست موقعیت‌ها در دسترس می‌ماند. اعلان‌های موجود، هشدار مصرف و قوانین پیش از انقضا اولویت دارند. متن گروه‌های خارجی با پیام‌های مستقل را جداگانه تنظیم کنید. در درخواست بعدی همان نسخه، وضعیت ارسال نمی‌شود. برنامه زمان مخفی شدن را تعیین می‌کند و تأیید نصب به پنل نمی‌فرستد. تغییر تاریخ لینک امضاشده را تغییر نمی‌دهد. پس از ارتقا یک بار دانلود ممکن است. جستجوی پرچم با نام کشور به زبان‌های پشتیبانی‌شده در مرورگر، کد و ایموجی کار می‌کند."
            ],
            [
                "安装状态与重复下载",
                "在订阅设置中打开自定义消息，启用显示消息，填写地理文件安装状态并保存。留空即可静默下载。每次提供新版 DAT 时，面板只向 Happ 和 INCY 发送一次 announce，节点列表保持可用。已有公告、流量提示和到期前规则优先。已覆盖消息的外部组需要单独配置。下次请求同一版本时不再发送状态。客户端决定何时隐藏提示，面板不会收到安装确认。日期变化不会更改签名 DAT 链接。升级后可能会重新下载一次。国旗支持按浏览器语言中的国家名称、代码或表情符号搜索。"
            ]
        ]
    ],
    [
        'geofile-global-opt-in',
        [
            [
                'Геофайлы: включение и выключение',
                'В настройках подписки → Дополнительные параметры сначала включите JSON на базовом пути, затем «Система геофайлов Remnacust». Общий переключатель по умолчанию выключен, в том числе после перехода на эту версию. Пока он выключен, значки и команды геофайлов у шаблонов скрыты; включить их через API тоже нельзя. Библиотека и сохранённые назначения не удаляются. В меню ⋯ на карточке шаблона выберите «Включить геофайлы». Вкладка «Геофайлы» появится только у включённого шаблона. Для отключения выберите «Выключить геофайлы» в том же меню. Новые шаблоны по умолчанию выключены. При доставке DAT для Happ и Incy панель объединяет выбранные категории по типу. Например, для подписки «ЭРА» клиент получает ЭРА-geoip.dat и ЭРА-geosite.dat, когда нужны оба типа. Файлы библиотеки остаются раздельными. Выключение общего переключателя прекращает автоматическое добавление правил и DAT во всех форматах новых подписок и фоновые обновления источников, сохраняя предпочтения шаблонов. Для отключения JSON достаточно сначала выключить общий переключатель. Выключение отдельного шаблона влияет только на него. Явно написанные администратором geosite:, geoip:, ext:, секция geodata и заголовок routing сохраняются при любом положении переключателей. Ссылка на категорию сама файл не скачивает: загрузку и обновление ручного источника настраивают отдельно в поддерживающем приложении. Ручные операции с библиотекой доступны и при выключенной системе. После изменения обновите подписку в приложении. Уже начатая обработка может завершиться с прежними настройками; ранее выданные подписанные URL остаются действительными.'
            ],
            [
                'Geofiles: enabling and disabling',
                'In Subscription settings → Additional options, enable JSON at the base path, then Remnacust geofile system. The master switch defaults to off, including after upgrading to this version. While off, template geofile icons and commands are hidden and API enabling is rejected. The library and saved assignments remain. Use the ⋯ menu on a template card to enable or disable geofiles. Only enabled templates show the Geofiles tab. New templates start with geofiles off. For DAT delivery to Happ and Incy, selected categories are combined by type. For example, a subscription named ERA receives ERA-geoip.dat and ERA-geosite.dat when both types are needed. Library files stay separate. Turning the master off stops automatic rules and DAT delivery in every newly generated subscription format and pauses source schedules, retaining template preferences. Turn the master off before disabling base-path JSON. Disabling one template affects only that template. Explicit administrator-written geosite:, geoip:, ext:, geodata and routing headers remain unchanged in either state. A category reference does not download a file: configure manual source downloads and updates separately in a compatible app. Manual library operations remain available while the system is off. Refresh the subscription in the app after changing settings. In-flight requests may finish using earlier settings; previously issued signed URLs remain valid.'
            ],
            [
                'فعال و غیرفعال‌کردن فایل‌های جغرافیایی',
                'در تنظیمات اشتراک ← گزینه‌های بیشتر، ابتدا JSON در مسیر پایه و سپس «سامانه فایل‌های جغرافیایی Remnacust» را روشن کنید. کلید اصلی به‌صورت پیش‌فرض، حتی پس از ارتقا به این نسخه، خاموش است. در حالت خاموش، نماد و فرمان قالب‌ها پنهان است و فعال‌سازی از API نیز رد می‌شود؛ کتابخانه و تخصیص‌های ذخیره‌شده باقی می‌مانند. سپس از ⋯ هر قالب جداگانه فایل‌ها را فعال کنید. نماد وضعیت را نشان می‌دهد و قالب جدید خاموش است. زبانه فقط برای قالب فعال نمایش داده می‌شود. از همان منوی ⋯ برای غیرفعال کردن استفاده کنید. برای Happ و Incy دسته‌های انتخابی هر نوع در یک فایل مانند ERA-geoip.dat و ERA-geosite.dat با نام اشتراک ترکیب می‌شوند. فایل‌های کتابخانه جدا می‌مانند. خاموش‌کردن کلید اصلی، افزودن خودکار قواعد و DAT در همه قالب‌های خروجی اشتراک تازه و زمان‌بندی منابع را متوقف می‌کند و انتخاب قالب‌ها را نگه می‌دارد. پیش از خاموش‌کردن JSON، کلید اصلی را خاموش کنید. خاموش‌کردن یک قالب فقط همان قالب را تغییر می‌دهد. قواعد دستی مدیر شامل geosite:، geoip:، ext:، بخش geodata و هدر routing در هر حالت حفظ می‌شوند. ارجاع دسته فایل را دانلود نمی‌کند؛ دانلود و به‌روزرسانی منبع دستی را جداگانه در برنامه سازگار تنظیم کنید. عملیات دستی کتابخانه هنگام خاموشی نیز در دسترس است. پس از تغییر، اشتراک را در برنامه تازه کنید. درخواست در حال اجرا ممکن است با تنظیم قبلی تمام شود و URL امضاشده قبلی معتبر می‌ماند.'
            ],
            [
                '启用和关闭地理文件',
                '在订阅设置 → 附加选项中，先启用基础路径 JSON，再启用 Remnacust 地理文件系统。总开关默认关闭，升级到本版本后也为关闭。关闭时模板的地理文件图标和操作隐藏，API 也拒绝启用；文件库和已保存分配保持不变。然后通过各模板的 ⋯ 单独启用。图标显示状态，新模板默认关闭。仅已启用的模板显示地理文件页签。在同一 ⋯ 菜单中可以关闭。向 Happ 和 Incy 发送 DAT 时，按类型合并所选分类，并以订阅名称命名，例如 ERA-geoip.dat 和 ERA-geosite.dat。文件库仍保留独立文件。关闭总开关会停止在所有新订阅格式中自动添加规则和 DAT，并暂停来源定时更新，同时保留模板偏好。关闭基础路径 JSON 前，先关闭总开关。单独关闭模板只影响该模板。管理员手写的 geosite:、geoip:、ext:、geodata 和 routing 标头始终保留。分类引用本身不会下载文件，需在兼容应用中另行设置手动来源下载与更新。系统关闭时仍可手动操作文件库。更改后请在应用中刷新订阅。已开始的请求可能使用先前设置完成，此前签发的 URL 继续有效。'
            ]
        ]
    ],
    [
        'geofile-cold-start',
        [
            [
                'Запуск и параллельные запросы',
                'После запуска панели первая подписка с геофайлами может готовиться дольше обычного. При большом числе запросов дождитесь завершения и повторите загрузку. Ответ 503 с Retry-After: 2 означает, что следующую попытку следует сделать не раньше чем через две секунды. Страница подписки ждёт ответ панели до 30 секунд. При ошибке доступа проверьте права и подключение страницы к панели.'
            ],
            [
                'Startup and concurrent requests',
                'After panel startup, the first subscription using geofiles may take longer to prepare. When many requests arrive, allow preparation to finish and retry. A 503 response with Retry-After: 2 means waiting at least two seconds before the next attempt. The subscription page waits up to 30 seconds for the panel. For an access error, check permissions and the page connection to the panel.'
            ],
            [
                'راه‌اندازی و درخواست‌های هم‌زمان',
                'پس از راه‌اندازی پنل، آماده‌سازی نخستین اشتراک دارای فایل جغرافیایی ممکن است بیشتر طول بکشد. هنگام درخواست زیاد منتظر پایان آماده‌سازی بمانید و دوباره تلاش کنید. پاسخ 503 با Retry-After: 2 یعنی دست‌کم دو ثانیه تا تلاش بعدی صبر کنید. صفحه اشتراک تا ۳۰ ثانیه منتظر پنل می‌ماند. برای خطای دسترسی، مجوزها و اتصال صفحه به پنل را بررسی کنید.'
            ],
            [
                '启动与并发请求',
                '面板启动后，首次准备含地理文件的订阅可能较慢。请求较多时，请等待准备完成后重试。503 响应及 Retry-After: 2 表示至少等待两秒再尝试。订阅页面最多等待面板 30 秒。出现访问错误时，请检查权限及订阅页面与面板的连接。'
            ]
        ]
    ],
    [
        'geofile-removal',
        [
            [
                'Удаление геофайла из шаблона',
                'Сохраните шаблон и обновите подписку в приложении. Если эта подписка раньше получала наши DAT, полное отключение кастомных файлов или переход всех её профилей на обычные правила заменяет их источники стандартными GeoIP/GeoSite из Loyalsoldier/v2ray-rules-dat — теми же адресами, что указаны в документации Happ и INCY. Пустой URL сам по себе не восстанавливает сохранённый DAT. Панель сохраняет имя ранее выданного профиля, повышает его ревизию, очищает только свои дополнительные списки правил и отключает обрезку файлов и периодическое скачивание. Приложение должно успешно загрузить стандартные файлы, затем переподключить VPN. Это не команда возврата точных встроенных файлов конкретной версии приложения. При ошибке загрузки восстановление ещё не завершено. Ручные правила geosite:/geoip: в JSON сохраняются без изменений. Явный заголовок routing и ручная секция geodata имеют приоритет: их источники панель не заменяет. Новая подписка без истории автоматических файлов не получает команду скачивания. Восстановление требует сохранённой серверной истории этого профиля и устройства; при её утрате или смене имени восстановите штатные геофайлы средствами приложения. Пока хотя бы один профиль подписки использует наш DAT, стандартные источники не подставляются вместо него. При удалении одного из нескольких файлов одного вида объединённый DAT содержит оставшиеся источники, а ссылки и списки удалённого вида очищаются. Другие профили приложения и библиотека не удаляются. Изменение содержимого DAT меняет подписанный адрес; неизменённый файл сохраняет адрес. Ранее выданные ссылки и проверки .sha256 остаются действительными.'
            ],
            [
                'Removing a geofile from a template',
                'Save the template and refresh the subscription in the app. If this subscription previously received our DAT files, disabling all custom files or returning all its profiles to inline rules replaces their sources with standard GeoIP/GeoSite from Loyalsoldier/v2ray-rules-dat, using the addresses documented by Happ and INCY. An empty URL alone does not restore a saved DAT. The panel keeps the previously issued profile name, advances its revision, clears only its additional rule lists and disables file trimming and scheduled downloads. The app must successfully download the standard files; reconnect the VPN afterwards. This does not restore the exact bundled files of a particular app version. Recovery remains incomplete if the download fails. Manual geosite:/geoip: rules in JSON remain unchanged. An explicit routing header or manual geodata section takes precedence: the panel does not replace those sources. A fresh subscription without managed-file history receives no download instruction. Recovery requires retained server history for that profile and device; if it is lost or the name changes, restore standard geofiles using the app. Standard sources never replace a managed DAT while any subscription profile still uses it. Removing one of several files of the same kind leaves only the remaining sources in the combined DAT; URLs and lists for a removed kind are cleared. Other app profiles and the library are preserved. Changed DAT content receives a new signed address; unchanged content keeps its address. Previously issued links and .sha256 checks remain valid.'
            ],
            [
                'حذف فایل جغرافیایی از قالب',
                'قالب را ذخیره و اشتراک را در برنامه تازه کنید. اگر این اشتراک قبلاً DAT ما را دریافت کرده باشد، با خاموش‌کردن همه فایل‌های سفارشی یا بازگشت همه پروفایل‌های آن به قواعد داخلی، منابع با GeoIP/GeoSite استاندارد Loyalsoldier/v2ray-rules-dat جایگزین می‌شوند؛ همان نشانی‌های مستندات Happ و INCY. نشانی خالی به‌تنهایی DAT ذخیره‌شده را بازیابی نمی‌کند. پنل نام پروفایل قبلی را حفظ، نسخه را افزایش، فقط فهرست قواعد خود را پاک و برش فایل و دانلود دوره‌ای را غیرفعال می‌کند. برنامه باید فایل‌های استاندارد را با موفقیت دریافت کند؛ سپس VPN را دوباره وصل کنید. این کار فایل‌های دقیق همراه یک نسخه مشخص برنامه را برنمی‌گرداند. با شکست دانلود بازیابی کامل نشده است. قواعد دستی geosite:/geoip: در JSON تغییر نمی‌کنند. هدر صریح routing یا بخش دستی geodata اولویت دارد و پنل منابع آن را جایگزین نمی‌کند. اشتراک جدید بدون سابقه فایل خودکار فرمان دانلود نمی‌گیرد. بازیابی به سابقه سرور برای همان پروفایل و دستگاه نیاز دارد؛ اگر سابقه از بین رفته یا نام عوض شده، فایل‌های استاندارد را با امکانات برنامه بازیابی کنید. تا وقتی یکی از پروفایل‌های اشتراک از DAT ما استفاده کند، منبع استاندارد جای آن را نمی‌گیرد. با حذف یکی از چند فایل هم‌نوع، DAT ترکیبی فقط منابع باقی‌مانده را دارد؛ نشانی و فهرست نوع حذف‌شده پاک می‌شوند. پروفایل‌های دیگر برنامه و کتابخانه حفظ می‌شوند. محتوای DAT جدید نشانی امضاشده جدید دارد؛ محتوای ثابت همان نشانی را نگه می‌دارد. پیوندهای قبلی و بررسی .sha256 معتبر می‌مانند.'
            ],
            [
                '从模板移除地理文件',
                '保存模板并在应用中刷新订阅。如果该订阅此前接收过我们的 DAT，关闭全部自定义文件或将其所有配置恢复为内嵌规则后，面板会把来源改为 Loyalsoldier/v2ray-rules-dat 的标准 GeoIP/GeoSite，地址与 Happ 和 INCY 文档一致。空 URL 本身不会恢复已保存的 DAT。面板保留之前签发的配置名称、提高版本、仅清空自己的附加规则列表，并关闭文件裁剪和定期下载。应用必须成功下载标准文件，然后重新连接 VPN。这不等于恢复某一应用版本随附文件的精确副本；下载失败时恢复尚未完成。JSON 中手写的 geosite:/geoip: 规则保持不变。显式 routing 标头和手写 geodata 区段优先，面板不会替换这些来源。没有自动文件历史的新订阅不会收到下载指令。恢复需要服务器保留同一配置和设备的历史；历史丢失或名称更改时，请使用应用自身功能恢复标准地理文件。只要订阅仍有一个配置使用我们的 DAT，就不会用标准来源替换它。同一类型的多个文件中移除一个后，合并 DAT 只保留其余来源；已移除类型的下载地址和规则列表会清空。其他应用配置和文件库保持不变。DAT 内容变化会生成新的签名地址；内容不变时地址不变。此前签发的链接和 .sha256 校验仍然有效。'
            ]
        ]
    ],
    [
        'geofile-geoip-resolution',
        [
            [
                'GeoIP для доменных адресов',
                'При наличии GeoIP итоговый Xray JSON использует IPOnDemand: DNS-разрешение выполняется при достижении IP-правила. Это позволяет DIRECT, REJECT и балансерам по GeoIP срабатывать перед общим правилом TCP/UDP. Способ доставки — встроенные правила или DAT — не меняет это поведение. Ручные правила выше сохраняют приоритет; исходный шаблон не перезаписывается. Только GeoSite и другие форматы клиентов не меняют стратегию DNS. Если IP определить не удалось, действуют следующие правила.'
            ],
            [
                'GeoIP for domain destinations',
                'When geofiles generate GeoIP rules, the final Xray JSON uses IPOnDemand: DNS resolution occurs when an IP rule is reached. DIRECT, REJECT and GeoIP balancers can then match before the TCP/UDP catch-all. Inline rules and downloaded DAT use the same behavior. Earlier manual rules retain priority and the source template is not overwritten. Domain-only GeoSite and other client formats keep their DNS strategy. If resolution fails, subsequent routing rules apply.'
            ],
            [
                'GeoIP برای مقصدهای دامنه‌ای',
                'اگر فایل جغرافیایی قانون GeoIP تولید کند، خروجی Xray JSON از IPOnDemand استفاده می‌کند و هنگام رسیدن به قانون IP، دامنه حل می‌شود. سپس DIRECT، REJECT و متعادل‌ساز GeoIP پیش از قانون عمومی TCP/UDP اعمال می‌شوند. قواعد داخلی و DAT دانلودی رفتار یکسان دارند. اولویت قواعد دستی قبلی و قالب اصلی حفظ می‌شود. GeoSite تنها و دیگر قالب‌ها راهبرد DNS خود را نگه می‌دارند. اگر حل نام ناموفق باشد، قواعد بعدی اجرا می‌شوند.'
            ],
            [
                '域名目标的 GeoIP',
                '地理文件生成 GeoIP 规则时，最终 Xray JSON 使用 IPOnDemand，在处理 IP 规则时解析域名，使 DIRECT、REJECT 和 GeoIP 均衡器能在 TCP/UDP 兜底规则之前匹配。内嵌规则和下载 DAT 的行为相同。此前手动规则的优先级不变，源模板不会被覆盖。仅含域名的 GeoSite 及其他客户端格式保留原有 DNS 策略。解析失败时继续应用后续路由规则。'
            ]
        ]
    ],
    [
        'geofile-client-delivery',
        [
            [
                'Автоматическая доставка и размер геофайлов',
                'При включённом JSON на базовой ссылке Throne 1.x начиная со стабильной 1.2.0 получает полный массив Xray JSON по своему User-Agent. Если клиент передаёт номер beta-сборки, поддержка начинается с 1.2.0-beta.5. Старые и нераспознанные версии сохраняют прежний формат. Явные /json и /v2ray-json выбирают конфигурацию даже с браузерным User-Agent. Это не включает специальные расширения или доставку DAT Happ/INCY для Throne; действуют обычные правила и бюджеты совместимых клиентов. Явные правила формата и запрета доступа сохраняются. Ручного переключателя доставки больше нет. Сначала все выбранные геофайлы преобразуются в правила. В INCY длинные списки без запятых сохраняются в поддерживаемой Xray строковой форме без потери условий. Для каждого итогового профиля отдельно действует настроенный порог условий (по умолчанию 20 000). DAT выбирается только для превысившего его профиля; остальные сохраняют встроенные правила. Независимый защитный предел — 900 000 байт после форматирования с четырьмя пробелами и раскрытия StringList; он может сработать раньше порога условий. Старого переключения при 90 КБ больше нет. Это запас совместимости панели, а не опубликованный точный лимит приложения. Несколько хостов не суммируются для этого сравнения; отдельный предел полного ответа 16 MiB сохраняется. Если один профиль слишком велик, поддерживаемые Happ/INCY получают объединённые DAT с отдельными именами категорий. Лимиты разворачивания правил также могут переключить доставку. Другие Xray-клиенты получают до 50 000 встроенных условий из файлов одного шаблона без заголовков Happ/INCY; настраиваемый порог относится только к автоматической DAT-доставке. В разделе «Геофайлы» → «Общий порог обычных правил» укажите от 1 до 250 000 адресов/условий (по умолчанию 20 000). Это общая настройка всех шаблонов, не количество строк JSON. После сохранения обновите подписку; шаблоны пересохранять не нужно. Независимые ограничения размера могут переключить доставку раньше. Ограничения компиляции, размера шаблона и полного ответа сохраняются; правила не обрезаются. Приложение должно поддерживать импорт полной JSON-конфигурации. Подписка со ссылками серверов не переносит маршрутизацию. v2rayTun использует собственный формат routing, а не профиль Happ/INCY. При включённом JSON на базовом адресе v2rayTun получает полную конфигурацию с этими правилами. Исключения хостов и явный запрет JSON в правилах выдачи продолжают действовать. Для sing-box/Mihomo/Clash/Stash небольшие наборы встроены, большие — удалённые; бинарный SRS всегда удалённый. Для совместимости старый Clash получает собственные наборы через загрузку. DIRECT, REJECT, группы и порядок правил сохраняются. Собственный routing и геоданные не перезаписываются: при конфликте и невозможности безопасной выдачи будет ошибка. Профиль использует название подписки из profile-title с переопределениями сквада, иначе домен подписки; короткий стабильный суффикс различает подписки с одинаковым именем. Старое поле downloadToClient принимается для совместимости, но больше не выбирает способ доставки. Интервал клиента действует только при удалённой доставке; загрузка на сервер имеет отдельное расписание. При расчёте размера учитывается обратное разворачивание строковых списков Xray в массивы: маленький ответ HTTP не гарантирует маленькую конфигурацию клиента. Бюджет 900 000 байт применяется отдельно к каждому профилю Happ/INCY. Ссылки геофайлов используют HTTPS-домен текущего запроса подписки, включая CDN. CDN и обратный прокси должны сохранять исходный Host; произвольные Forwarded/X-Forwarded-Host не доверены. Страница подписки передаёт свой адрес панели с действующим API-токеном страницы; обновите оба компонента. Меняется только адрес ссылок этого ответа, а не сервер подключения к панели, подписи или пути DAT и .sha256. Геофайлы и подписки не кешируйте публично на CDN.'
            ],
            [
                'Automatic geofile delivery and size',
                'With JSON enabled on the base link, Throne 1.x from stable 1.2.0 receives full Xray JSON arrays through its User-Agent. If a beta build is reported, support starts at 1.2.0-beta.5. Older or unrecognized versions keep their previous format. Explicit /json and /v2ray-json choose a configuration even with a browser User-Agent. This does not grant Throne special Happ/INCY extensions or DAT delivery; normal compatible-client rules and budgets apply. Explicit format choices and access denials remain effective. There is no manual delivery switch. All selected geofiles are first converted to inline rules. INCY receives long comma-free lists in lossless Xray StringList form. The configured condition threshold (20,000 by default) applies independently to each final profile. Only an oversized profile switches to DAT; other profiles retain inline rules. An independent 900,000-byte safety budget after four-space formatting and StringList expansion may apply earlier. The former 90 KB switching threshold has been removed. This is a panel compatibility reserve, not a documented exact application limit. Host profiles are not added together for this comparison. A separate 16 MiB full-response transport limit remains. If a profile is too large, supported Happ/INCY receive bundled DAT with isolated category names. Inline compilation limits can also trigger downloads. Other Xray clients receive up to 50,000 inline conditions across files in one template without Happ/INCY headers; the configurable threshold applies only to automatic DAT delivery. Under Geofiles → Shared inline rule threshold, enter 1–250,000 addresses/conditions (default 20,000). This is shared by all templates and counts entries, not JSON lines. Save and refresh the subscription; templates do not need to be saved again. Independent size limits may switch delivery earlier. Compilation, template-size and full-response bounds remain; rules are never truncated. The app must support full JSON configuration import. Server-link subscriptions do not carry routing. v2rayTun uses its own routing format, not a Happ/INCY profile. With JSON at the base address enabled, v2rayTun receives the full configuration with these rules. Host exclusions and an explicit JSON opt-out in response rules still apply. Small sing-box/Mihomo/Clash/Stash datasets are inline and large ones remote; binary SRS is always remote. Legacy Clash also downloads native providers for compatibility. DIRECT, REJECT, groups and routing order are preserved. Manual routing/geodata are not overwritten: incompatible oversized output fails explicitly. Profile names use the subscription profile-title, including squad overrides, or the subscription domain as fallback; a stable short suffix isolates identical names. Legacy downloadToClient is accepted but no longer chooses delivery. Client intervals apply only to remote delivery; server refresh has a separate schedule. Size accounting includes Xray StringList expansion back into arrays: a small HTTP response can still produce a large client configuration. The 900,000-byte budget applies separately to each Happ/INCY profile. Geofile links use the HTTPS authority of the current subscription request, including CDN. The CDN and reverse proxy must preserve the original Host; arbitrary Forwarded/X-Forwarded-Host are not trusted. A subscription page relays its authority using its current scoped API token; update both components. Only links in that response change, not the configured panel server, signatures or DAT/.sha256 paths. Do not publicly cache subscriptions or geofiles on the CDN.'
            ],
            [
                'تحویل خودکار و اندازه فایل جغرافیایی',
                'با فعال بودن JSON در لینک پایه، Throne 1.x از نسخه پایدار 1.2.0 آرایه کامل Xray JSON را با User-Agent خود دریافت می‌کند. اگر شماره بتا ارسال شود، حداقل نسخه 1.2.0-beta.5 است. نسخه قدیمی یا ناشناخته قالب قبلی را حفظ می‌کند. مسیرهای /json و /v2ray-json حتی با User-Agent مرورگر پیکربندی می‌دهند. این قابلیت افزونه‌ها یا دریافت DAT مخصوص Happ/INCY را به Throne نمی‌دهد و بودجه معمول حفظ می‌شود. قوانین صریح قالب و منع دسترسی معتبر می‌مانند. کلید انتخاب دستی روش تحویل حذف شده است. ابتدا قوانین همه فایل‌های انتخاب‌شده ساخته می‌شوند. فهرست‌های بلند INCY بدون ویرگول به قالب StringList در Xray تبدیل می‌شوند و شرطی حذف نمی‌شود. آستانه تعداد شرط (پیش‌فرض 20,000) برای هر پروفایل نهایی جداگانه است. فقط پروفایل بزرگ از DAT استفاده می‌کند؛ بقیه قوانین داخلی را نگه می‌دارند. سقف مستقل 900,000 بایت پس از قالب‌بندی چهار فاصله و بازکردن StringList ممکن است زودتر اعمال شود. آستانه قدیمی 90 KB حذف شده است؛ این حاشیه سازگاری پنل است، نه سقف رسمی برنامه. اندازه میزبان‌ها با هم جمع نمی‌شود. سقف انتقال کل پاسخ 16 MiB جداگانه باقی است. پروفایل بزرگ در Happ/INCY پشتیبانی‌شده از DAT ترکیبی با نام دسته‌های جدا استفاده می‌کند؛ محدودیت پردازش قوانین هم می‌تواند دانلود را انتخاب کند. کلاینت‌های دیگر Xray تا 50,000 شرط داخلی از فایل‌های یک قالب و بدون سربرگ Happ/INCY می‌گیرند؛ آستانه قابل تنظیم فقط برای تحویل خودکار DAT است. در فایل‌های جغرافیایی ← آستانهٔ مشترک قوانین، از 1 تا 250,000 آدرس/شرط وارد کنید (پیش‌فرض 20,000). این تنظیم برای همهٔ قالب‌ها است و خطوط JSON را نمی‌شمارد. ذخیره کنید و اشتراک را به‌روز کنید؛ ذخیرهٔ دوبارهٔ قالب لازم نیست. محدودیت مستقل حجم ممکن است زودتر تحویل را تغییر دهد. محدودیت کامپایل، اندازه قالب و پاسخ باقی است و قوانین بریده نمی‌شوند. برنامه باید ورود کامل JSON را پشتیبانی کند. اشتراک لینک سرورها مسیریابی را منتقل نمی‌کند. v2rayTun قالب routing مخصوص خود دارد، نه پروفایل Happ/INCY. با فعال بودن JSON در آدرس پایه، v2rayTun پیکربندی کامل با این قوانین را می‌گیرد. استثناهای میزبان و لغو صریح JSON در قوانین پاسخ همچنان اعمال می‌شوند. مجموعه کوچک sing-box/Mihomo/Clash/Stash داخلی و مجموعه بزرگ راه دور است؛ SRS باینری همیشه راه دور است. برای سازگاری، Clash قدیمی مجموعه بومی را دانلود می‌کند. عملکردها و ترتیب قوانین حفظ می‌شوند و routing یا داده جغرافیایی دستی بازنویسی نمی‌شود. نام از profile-title اشتراک با تنظیمات اسکواد، یا دامنه اشتراک گرفته می‌شود؛ پسوند کوتاه ثابت نام‌های یکسان را جدا می‌کند. downloadToClient قدیمی پذیرفته می‌شود ولی روش تحویل را تعیین نمی‌کند. فاصله کلاینت فقط برای دانلود است و تازه‌سازی سرور برنامه جدا دارد. محاسبه اندازه، تبدیل دوباره StringList به آرایه را نیز در بر می‌گیرد؛ پاسخ کوچک HTTP ممکن است در کلاینت بزرگ شود. بودجه ۹۰۰٬۰۰۰ بایت جداگانه برای هر نمایه Happ/INCY است. پیوند فایل‌ها از دامنه HTTPS درخواست فعلی اشتراک، از جمله CDN، استفاده می‌کند. CDN و پراکسی باید Host اصلی را حفظ کنند؛ Forwarded و X-Forwarded-Host دلخواه مورد اعتماد نیستند. صفحه، دامنه را با توکن معتبر و محدود API به پنل می‌دهد؛ هر دو جزء را به‌روز کنید. فقط نشانی پیوندهای همان پاسخ تغییر می‌کند، نه سرور پنل یا امضا و مسیر DAT/.sha256. اشتراک و فایل را در CDN عمومی کش نکنید.'
            ],
            [
                '地理文件自动交付与大小',
                '启用基础链接 JSON 后，Throne 1.x 从稳定版 1.2.0 起可通过自身 User-Agent 获取完整 Xray JSON 数组；若发送 beta 版本号，最低为 1.2.0-beta.5。旧版或未识别版本保持原格式。明确使用 /json 或 /v2ray-json 时，即使 User-Agent 被识别为浏览器也会返回配置。此功能不授予 Throne 专用 Happ/INCY 扩展或 DAT 交付能力，仍遵守普通兼容客户端规则及预算。明确格式选择和访问限制仍然生效。 不再提供手动交付开关。面板先将全部所选地理文件生成为内嵌规则。INCY 的大型无逗号列表使用无损 Xray StringList 格式。配置的条件阈值（默认 20,000）独立应用于每个最终配置。仅超限配置切换到 DAT，其他配置保留内嵌规则。四空格格式化及 StringList 展开后仍有独立的 900,000 字节安全预算，可能更早触发。旧 90 KB 切换阈值已移除；这是面板兼容性预留，并非应用官方精确限制。此检查不累加多个主机，整个响应仍有独立的 16 MiB 传输上限。配置过大时，受支持的 Happ/INCY 使用分类命名隔离的合并 DAT；内嵌处理限制也可能触发下载。其他 Xray 客户端可从一个模板的文件内嵌最多 50,000 个条件，不发送 Happ/INCY 头；可配置的阈值仅用于自动 DAT 交付。在地理文件 → 全局内联规则阈值中设置 1–250,000 个地址或条件（默认 20,000）。该设置适用于所有模板，统计的是条目而非 JSON 行数。保存后更新订阅即可，无需重新保存模板。独立大小限制可能提前触发切换。仍保留编译、模板大小和完整响应的限制，不截断规则。应用必须支持完整 JSON 配置导入。服务器链接订阅不携带路由。v2rayTun 使用自己的 routing 格式，而非 Happ/INCY 配置。启用基本地址 JSON 时，v2rayTun 会收到包含这些规则的完整配置。主机排除设置及响应规则中的明确 JSON 禁用仍然生效。sing-box/Mihomo/Clash/Stash 小型数据集内嵌，大型数据集远程加载；二进制 SRS 始终远程加载。为兼容旧版 Clash，原生规则集也采用下载方式。DIRECT、REJECT、分组及规则顺序均保留，不覆盖手动 routing 或地理数据。配置名称使用订阅 profile-title（包含小队覆盖），未设置时使用订阅域名，稳定短后缀用于隔离同名订阅。旧 downloadToClient 字段仍可读取，但不再控制交付方式。客户端间隔仅适用于下载，服务器刷新使用独立计划。 大小计算包含 Xray StringList 重新展开为数组的开销；HTTP 响应较小并不代表客户端配置较小。900,000 字节预算独立用于每个 Happ/INCY 配置。 地理文件链接使用当前订阅请求的 HTTPS 域名，包括 CDN。CDN 和反向代理必须保留原始 Host；不信任任意 Forwarded/X-Forwarded-Host。订阅页面通过有效的受限 API 令牌传递域名，因此需要同时更新两个组件。仅当前响应链接的域名变化，面板上游、签名和 DAT/.sha256 路径保持不变。不要在 CDN 公开缓存订阅或地理文件。'
            ]
        ]
    ],
    [
        'geofile-server-refresh',
        [
            [
                'Автозагрузка на сервер и защита обновлений',
                'Выберите файл в общей библиотеке и настройте HTTPS-источник, автоматическое обновление и серверный интервал от 15 минут до 30 дней. Эти настройки сохраняются сразу для всех шаблонов с этим файлом. Импорт по URL запоминает источник; для файла с ПК URL задаётся отдельно. Автозагрузка по умолчанию выключена. Планировщик проверяет расписание раз в минуту; сохраняемая аренда не допускает повторной параллельной загрузки одного файла. Ошибка источника, новый запуск панели и ручной повтор не сбрасывают интервал. Проверяются адреса, перенаправления, размер, формат и категории действующих шаблонов. Ошибка оставляет последнюю исправную копию; состояние и время следующей проверки видны в библиотеке. Исходный URL с хешем остаётся неизменным, Обновляемые ссылки и подписанные URL отдают актуальную версию без immutable-кеша. Сервер и клиент имеют разные расписания, поэтому изменение не обязано появиться у клиента мгновенно. После успешного обновления источника новая выдача подписки использует актуальный файл. Встроенные правила заменяются при обновлении подписки, а DAT должен обновиться ещё и в приложении. Сохранённый профиль без обновления остаётся снимком прежних правил. Файл с ПК не меняется вслед за сторонним сайтом: задайте источник и включите автообновление. Разворачивание больших наборов во все профили увеличивает размер и не обновляет уже импортированные правила.'
            ],
            [
                'Server auto downloads and update safety',
                'Select a library file and configure its HTTPS source, automatic updates and server interval from 15 minutes to 30 days. Settings save immediately for every template using that file. URL imports retain their source; PC uploads need a source URL. Auto updates default to off. The scheduler checks once a minute; a persisted lease prevents concurrent duplicate downloads. Source failure, panel restart and manual retries do not reset the interval. Addresses, redirects, size, format and categories used by active templates are validated. Errors retain the last working copy; status and next check are shown in the library. Original hashed URLs remain immutable; Updatable links and signed URLs return the active version without immutable caching. Server and client schedules are separate, so changes need not reach clients immediately. After a successful source update, newly generated subscriptions use the active file. Inline rules change when the subscription refreshes; downloaded DAT also needs to refresh in the app. An unrefreshed saved profile remains a snapshot. Manually uploaded files cannot follow third-party changes without a configured source and automatic updates. Expanding large lists into every profile increases size and does not update already imported rules.'
            ],
            [
                'دانلود خودکار سرور و ایمنی به‌روزرسانی',
                'فایل کتابخانه را انتخاب و منبع HTTPS، به‌روزرسانی خودکار و فاصله سرور از ۱۵ دقیقه تا ۳۰ روز را تنظیم کنید. تنظیمات فوراً برای همه قالب‌های استفاده‌کننده ذخیره می‌شود. واردکردن URL منبع را نگه می‌دارد؛ فایل رایانه به نشانی منبع نیاز دارد. خودکار به‌صورت پیش‌فرض خاموش است. زمان‌بند هر دقیقه بررسی می‌کند و اجاره پایدار مانع دانلود تکراری هم‌زمان می‌شود. خطای منبع، راه‌اندازی مجدد پنل و تکرار دستی فاصله را بازنشانی نمی‌کند. نشانی، تغییرمسیر، اندازه، قالب و دسته‌های قالب فعال بررسی می‌شوند. خطا آخرین نسخه سالم را حفظ می‌کند؛ وضعیت و زمان بررسی بعدی در کتابخانه است. URL هش‌دار اصلی تغییر نمی‌کند؛ پیوندهای به‌روزشونده و URL امضاشده نسخه فعال را بدون کش immutable می‌دهند. زمان‌بندی سرور و کلاینت جداست و تغییر لزوماً فوراً به کلاینت نمی‌رسد. پس از به‌روزرسانی موفق منبع، اشتراک تازه از فایل فعال استفاده می‌کند. قوانین داخلی با تازه‌سازی اشتراک و DAT با تازه‌سازی در برنامه عوض می‌شوند؛ پروفایل ذخیره‌شده بدون تازه‌سازی یک عکس قدیمی باقی می‌ماند. فایل آپلودشده دستی بدون منبع و فعال‌سازی به‌روزرسانی خودکار تغییر نمی‌کند. بازکردن فهرست‌های بزرگ در همه پروفایل‌ها اندازه را زیاد می‌کند و قوانین قبلاً واردشده را تازه نمی‌کند.'
            ],
            [
                '服务端自动下载与更新保护',
                '在库中选择文件，设置 HTTPS 来源、自动更新和 15 分钟至 30 天的服务端间隔。设置立即保存，并作用于使用此文件的所有模板。URL 导入会保存来源；电脑上传需另设来源 URL。自动更新默认关闭。调度器每分钟检查一次，持久租约避免同一文件重复并发下载。来源失败、面板重启和手动重试均不重置间隔。会验证地址、重定向、大小、格式以及活动模板使用的分类。出错时保留上一份可用副本；库中显示状态和下次检查时间。原始哈希 URL 保持不变；可更新链接和已签名 URL 返回当前版本，且不使用 immutable 缓存。服务端与客户端计划独立，因此更改不一定立即传入客户端。 源站更新成功后，新生成的订阅使用当前文件。内嵌规则需刷新订阅，DAT 还需在应用中刷新；未刷新的已保存配置仍是旧快照。手动上传的文件不会随第三方网站变化，需配置来源并启用自动更新。将大型列表展开到每个配置只会增加体积，不能刷新已导入规则。'
            ]
        ]
    ]
]

sections.push(
    [
        'geofile-shared-catalog',
        [
            [
                'Общий каталог и состав пула',
                'Готовые наборы — единая библиотека всех шаблонов: загрузки с ПК, по ссылке и опубликованные источники. Импорт выбирает запись, но не меняет шаблон. Добавьте файл, выберите категории и действие, затем сохраните. Неподходящие форматы остаются видимыми. Удаление из библиотеки действует везде; файл с сохранённой привязкой сначала нужно убрать из шаблона и сохранить. Несохранённая привязка текущего редактора удаляется вместе с файлом. Состав пула выбирает подключения; получатели всего шаблона задаются отдельно в свёрнутом разделе под редактором кода. Он необязателен. Счётчик пула исключает отключённые хосты, повторы и исключения XRAY_JSON; доступ пользователя и случайная выборка могут уменьшить результат. Для старого режима имён хостов направляйте правила на балансер, а не на неиспользуемый префикс.'
            ],
            [
                'Shared catalog and pool members',
                'Ready-made datasets is one library for every template: PC uploads, URL imports and published sources. Import selects the entry without changing the template. Attach the file, choose categories and action, then save. Incompatible formats remain visible. Library deletion applies everywhere; detach files used by saved templates and save first. An unsaved attachment in the current editor is removed with the file. Pool members select connections; recipients of the entire template are separate optional settings below the code editor. The pool count excludes disabled hosts, duplicates and XRAY_JSON exclusions; user access and random selection can reduce the result. With legacy host naming, target the balancer rather than an unused prefix.'
            ],
            [
                'فهرست مشترک و اعضای مخزن',
                'مجموعه‌های آماده یک کتابخانه برای همه قالب‌هاست: فایل رایانه، واردکردن URL و منابع منتشرشده. واردکردن فقط فایل را انتخاب می‌کند و قالب را تغییر نمی‌دهد. فایل را اضافه کنید، دسته و اقدام را انتخاب و ذخیره کنید. قالب ناسازگار همچنان دیده می‌شود. حذف از کتابخانه سراسری است؛ اتصال قالب ذخیره‌شده را ابتدا بردارید و ذخیره کنید. اتصال ذخیره‌نشده ویرایشگر فعلی همراه فایل حذف می‌شود. اعضای مخزن اتصال‌ها را انتخاب می‌کنند؛ دریافت‌کنندگان کل قالب در بخش اختیاری زیر ویرایشگر کد هستند. شمارنده، میزبان خاموش، تکراری و موارد مستثنای XRAY_JSON را حذف می‌کند؛ دسترسی کاربر و انتخاب تصادفی ممکن است نتیجه را کمتر کند. در نام‌گذاری قدیمی، قانون را به بالانسر هدایت کنید، نه پیشوند استفاده‌نشده.'
            ],
            [
                '共享目录和池成员',
                '“现成数据集”是所有模板共用的库，包括电脑上传、URL 导入和已发布来源。导入只选择条目，不修改模板。添加文件、选择分类和动作后保存。不兼容格式仍然可见。删除库文件会影响所有模板；已保存的引用必须先移除并保存。当前编辑器中未保存的引用随文件删除。池成员决定连接；整个模板的接收主机在代码编辑器下方的可选设置中配置。池计数排除停用主机、重复项和 XRAY_JSON 排除项，用户权限及随机选择可能进一步减少结果。旧版主机命名模式应将规则指向负载均衡器，而不是无效前缀。'
            ]
        ]
    ],
    [
        'geofile-happ-download-check',
        [
            [
                'Как проверить доставку в Happ и INCY',
                'Отсутствие анимации скачивания у небольшой подписки нормально: правила уже находятся в JSON. Для большого профиля требуется полная JSON-подписка и поддержка routing приложением. Используйте /json либо включите «Отдавать JSON на базовом пути подписки» в основных настройках подписки. Эта настройка формата сохраняется сразу. Автоматические геофайлы включаются отдельно через ⋯ нужного шаблона; переключателя JSON на вкладке геофайлов нет. Сохраните именно используемый шаблон, затем обновите подписку. Название профиля берётся из названия подписки; уже импортированное старое имя Remnacust приложение может сохранить отдельной записью, которую можно удалить в самом приложении. Если после смены способа нужна проверка фактического применения, используйте предварительный просмотр устройства и журнал приложения. Переподключение выполняйте самостоятельно; сервер не запускает туннель.'
            ],
            [
                'Checking delivery in Happ and INCY',
                'No download animation is expected for a small subscription: its rules are already in JSON. Large profiles require full JSON and client routing support. Use /json or enable “Serve JSON at base subscription path” in main subscription settings. This format setting saves immediately. Enable automatic geofiles separately through the template’s ⋯ menu; the Geofiles tab has no JSON toggle. Save the template actually assigned to the subscription, then refresh it. Routing profiles use the subscription title; a previously imported Remnacust name may remain as a separate entry that can be removed in the app. Check device preview and app logs to confirm delivery. Reconnect yourself if needed; the server never starts the tunnel.'
            ],
            [
                'بررسی تحویل در Happ و INCY',
                'نبود انیمیشن دانلود برای اشتراک کوچک طبیعی است؛ قوانین داخل JSON هستند. پروفایل بزرگ به JSON کامل و پشتیبانی routing برنامه نیاز دارد. از /json استفاده کنید یا تحویل JSON در مسیر اصلی اشتراک را در تنظیمات اصلی اشتراک فعال کنید؛ این گزینه قالب پاسخ را فوراً ذخیره می‌کند. فایل‌های خودکار از منوی ⋯ هر قالب جدا فعال می‌شوند؛ زبانه فایل‌ها کلید JSON ندارد. قالب فعال را ذخیره و اشتراک را تازه کنید. نام پروفایل از عنوان اشتراک می‌آید؛ نام قدیمی Remnacust ممکن است به‌صورت ورودی جدا باقی بماند و از داخل برنامه حذف شود. پیش‌نمایش دستگاه و گزارش برنامه روش تحویل را نشان می‌دهد. در صورت نیاز خودتان دوباره متصل شوید؛ سرور تونل را اجرا نمی‌کند.'
            ],
            [
                '检查 Happ 与 INCY 的交付方式',
                '小型订阅没有下载动画是正常现象，规则已在 JSON 内。大型配置需要完整 JSON 和应用 routing 支持。使用 /json，或在订阅主设置中启用基础路径返回 JSON，此格式设置立即保存。自动地理文件通过每个模板的 ⋯ 菜单单独启用；地理文件标签不再显示 JSON 开关。保存实际分配的模板并刷新订阅。配置名称使用订阅标题；旧 Remnacust 名称可能保留为单独条目，可在应用内删除。可通过设备预览及应用日志确认交付方式。需要重新连接时请自行操作，服务器不会启动隧道。'
            ]
        ]
    ]
)

sections.push([
    'subscription-refresh-integrity',
    [
        [
            'Обновление и целостность файлов',
            'Страница подписки передаёт DAT отдельно от JSON: предел JSON — 16 MiB, DAT — 64 MiB. Прерванная загрузка не считается успешной. Ошибка EOF или отсутствующая категория может означать неполный либо старый локальный файл. Используйте совместимые версии панели и отдельной страницы подписки, затем обновите подписку в приложении. Сверяйте DAT с соответствующим .sha256. После массового изменения хостов перечитайте результат и проверьте состояние нод: сохранение настроек и их применение на сервере выполняются отдельно.'
        ],
        [
            'Refresh and file integrity',
            'The subscription page transfers DAT separately from JSON: JSON has a 16 MiB limit and DAT a 64 MiB limit. Interrupted downloads are not successful. EOF or a missing category can indicate an incomplete or stale local file. Use compatible panel and separate subscription-page versions, then refresh the application subscription. Compare DAT with its .sha256. After bulk host changes, review the result and node status: saving settings and applying them on the server are separate stages.'
        ],
        [
            'به‌روزرسانی و صحت فایل‌ها',
            'صفحه اشتراک DAT را جدا از JSON منتقل می‌کند: سقف JSON برابر 16 MiB و DAT برابر 64 MiB است. دانلود ناقص موفق محسوب نمی‌شود. خطای EOF یا نبود دسته ممکن است از فایل محلی ناقص یا قدیمی باشد. نسخه سازگار پنل و صفحه اشتراک مستقل را به کار ببرید و سپس اشتراک برنامه را تازه کنید. DAT را با .sha256 مقایسه کنید. پس از تغییر گروهی هاست‌ها، نتیجه و وضعیت نود را بررسی کنید؛ ذخیره تنظیمات و اعمال آن‌ها در سرور دو مرحله جدا هستند.'
        ],
        [
            '更新与文件完整性',
            '订阅页面将 DAT 与 JSON 分开传输：JSON 上限为 16 MiB，DAT 上限为 64 MiB。中断下载不算成功。EOF 或缺少分类可能表示本地文件不完整或过期。请使用相互兼容的面板及独立订阅页面版本，再在应用中更新订阅，并将 DAT 与对应的 .sha256 比较。批量修改主机后，请检查结果和节点状态；保存设置与服务器应用设置是两个阶段。'
        ]
    ]
])

sections.push(
    [
        'geofile-library-editor',
        [
            [
                'Редактирование файлов библиотеки',
                'Откройте «Геофайлы», выберите файл в общей библиотеке и нажмите «Редактировать файл». Та же кнопка есть в карточке подключённого файла. Для готового набора обязательно укажите новое имя: сохранится независимая копия, которая заменит исходный набор только в текущем черновике шаблона. Сохраните шаблон, чтобы применить эту замену. Другие шаблоны продолжат использовать оригинал. Правки обычного загруженного файла сохраняются сразу и затрагивают все использующие его шаблоны.\n\nВ DAT выберите категорию: записи показаны постранично, с поиском. Можно менять домены и IP, тип доменной записи, удалять и добавлять записи. Атрибуты и остальные категории сохраняются. Для перехода к другой категории сначала сохраните или отмените правки. Текстовые JSON/YAML-наборы редактируются целиком до 8 MiB; SRS и более крупные текстовые файлы заменяются файлом того же формата, до 64 MiB.\n\nПосле ручной правки автообновление из источника выключается, чтобы не затереть изменения. Если файл уже изменён другим администратором или обновлением, сохранение отклоняется: закройте и заново откройте редактор. Нельзя удалить используемую сохранённым шаблоном категорию без перенастройки шаблона.'
            ],
            [
                'Editing library files',
                'Open Geofiles, choose a file in the shared library and select Edit file. The same action appears on an attached file. A preset requires a new name: saving creates an independent copy and replaces the source only in the current template draft. Save the template to apply that replacement. Other templates retain the original. Editing an ordinary uploaded file saves immediately and affects every template using it.\n\nFor DAT, select a category and browse or search paginated records. Edit domains, IPs and domain record types, remove records or add new ones. Attributes and other categories are preserved. Save or discard edits before changing categories. Text JSON/YAML sets can be edited in full up to 8 MiB; SRS and larger text files require a same-format replacement up to 64 MiB.\n\nManual editing disables automatic source refresh to preserve the changes. Concurrent administrator edits or refreshes cause a conflict rather than overwriting a newer revision: close and reopen the editor. A category used by a saved template cannot be removed without reconfiguring that template.'
            ],
            [
                'ویرایش فایل‌های کتابخانه',
                'در فایل‌های جغرافیایی، فایل کتابخانه مشترک را انتخاب و «ویرایش فایل» را بزنید. همین گزینه در کارت فایل متصل هم هست. مجموعه آماده به نام جدید نیاز دارد: کپی مستقل ساخته و فقط در پیش‌نویس قالب جاری جایگزین اصل می‌شود. برای اعمال جایگزینی، قالب را ذخیره کنید. قالب‌های دیگر اصل را نگه می‌دارند. ویرایش فایل بارگذاری‌شده عادی فوری ذخیره و در همه قالب‌های استفاده‌کننده اعمال می‌شود.\n\nبرای DAT، دسته را انتخاب کنید؛ رکوردها با صفحه‌بندی و جست‌وجو نمایش داده می‌شوند. دامنه، IP و نوع رکورد دامنه را ویرایش، حذف یا اضافه کنید. ویژگی‌ها و دسته‌های دیگر حفظ می‌شوند. پیش از تغییر دسته، ویرایش‌ها را ذخیره یا کنار بگذارید. JSON/YAML متنی تا 8 MiB کامل ویرایش می‌شود؛ SRS و متن بزرگ‌تر با فایل هم‌قالب تا 64 MiB جایگزین می‌شوند.\n\nویرایش دستی به‌روزرسانی خودکار منبع را برای حفظ تغییرات خاموش می‌کند. ویرایش یا تازه‌سازی هم‌زمان باعث تعارض می‌شود، نه بازنویسی نسخه جدید؛ ویرایشگر را ببندید و دوباره باز کنید. دسته مورد استفاده قالب ذخیره‌شده بدون تنظیم دوباره آن قالب قابل حذف نیست.'
            ],
            [
                '编辑库文件',
                '打开地理文件，从共享文件库选择文件并点击编辑文件。已附加文件的卡片中也有此操作。修改预设必须使用新名称：保存后创建独立副本，仅替换当前模板草稿中的原文件。请保存模板以应用替换。其他模板继续使用原文件。编辑普通上传文件会立即保存，并影响所有使用它的模板。\n\nDAT 按分类分页显示，可搜索、修改域名、IP 及域名记录类型，也可删除和新增记录。属性及其他分类会保留。切换分类前请保存或放弃更改。最大 8 MiB 的文本 JSON/YAML 可完整编辑；SRS 及更大的文本文件需用相同格式文件替换，最大 64 MiB。\n\n手动编辑后自动源更新会关闭，以保留更改。并发编辑或刷新会返回冲突，不会覆盖新版本；请关闭并重新打开编辑器。删除已保存模板所使用的分类前，必须先重新配置该模板。'
            ]
        ]
    ],
    [
        'geofile-manual-addresses',
        [
            [
                'Дополнительные адреса и маршруты',
                'На вкладке «Геофайлы» находится блок «Дополнительные адреса». Кнопка «Импорт» принимает JSON-правило Xray, массив или фрагменты через запятую, в том числе с завершающей запятой. Выберите действие для всех адресов либо сохраните маршруты из правил. Импорт добавляет отдельные правила текущего шаблона; дополнительные условия не отбрасываются молча, неподдерживаемый блок отклоняется целиком. Добавьте по одному домену, IP или CIDR на строку и выберите DIRECT, REJECT либо существующий маршрут VPN/автовыбора. example.com включает поддомены, full:example.com означает точное совпадение; доступны keyword: и regexp:. Домен и IP создают независимые правила, а не условие обязательного совпадения обоих. Правила добавляются перед геофайлами и общим маршрутом, поэтому подходят для исключений.\n\nЭто правила текущего шаблона: сохраните его и обновите подписку в приложении. Они не меняют общий файл библиотеки. В одном блоке не более 20 000 адресов и 2 MiB текста; большие списки загружайте файлом. Сложные ручные правила с дополнительными условиями остаются в редакторе кода. Для VPN выберите существующий рабочий выход или группу: название DIRECT либо REJECT не создаёт VPN-сервер.'
            ],
            [
                'Additional addresses and routes',
                'The Geofiles tab contains the Additional addresses section. Import accepts an Xray JSON rule, an array or comma-separated fragments, including a final comma. Choose one action for every address or retain the routes from the rules. Import creates separate rules in the current template; unsupported conditions reject the whole block rather than being silently dropped. Enter one domain, IP or CIDR per line and choose DIRECT, REJECT or an existing VPN/autoselect route. example.com includes subdomains; full:example.com is an exact match. keyword: and regexp: are also available. Domain and IP matches become independent rules rather than requiring both. Rules precede geofiles and the catch-all, making them useful exceptions.\n\nThese are rules in the current template: save it and refresh the app subscription. They do not change the shared library file. A block accepts at most 20,000 addresses and 2 MiB of text; upload larger lists as files. Complex manual rules with extra conditions remain in the code editor. For VPN, choose an existing working outbound or group: DIRECT or REJECT does not create a VPN server.'
            ],
            [
                'نشانی‌ها و مسیرهای تکمیلی',
                'بخش نشانی‌های تکمیلی در زبانه فایل‌های جغرافیایی قرار دارد. واردسازی قانون JSON مربوط به Xray، آرایه یا قطعه‌های جداشده با ویرگول، حتی با ویرگول پایانی را می‌پذیرد. یک عمل برای همه نشانی‌ها انتخاب کنید یا مسیرهای داخل قوانین را نگه دارید. قوانین جداگانه در قالب جاری ایجاد می‌شوند؛ شرط پشتیبانی‌نشده باعث رد کامل بلوک می‌شود و پنهانی حذف نمی‌شود. هر دامنه، IP یا CIDR را در یک خط وارد و DIRECT، REJECT یا مسیر موجود VPN/انتخاب خودکار را انتخاب کنید. example.com شامل زیردامنه‌هاست؛ full:example.com تطبیق دقیق است. keyword: و regexp: نیز موجودند. دامنه و IP قوانین مستقل می‌سازند، نه الزام تطبیق هم‌زمان هر دو. این قوانین پیش از فایل جغرافیایی و مسیر نهایی قرار می‌گیرند و برای استثنا مناسب‌اند.\n\nقوانین متعلق به قالب جاری‌اند؛ آن را ذخیره و اشتراک برنامه را تازه‌سازی کنید. فایل مشترک کتابخانه تغییر نمی‌کند. هر بلوک حداکثر 20٬000 نشانی و 2 MiB متن دارد؛ فهرست بزرگ‌تر را فایل بارگذاری کنید. قوانین پیچیده با شرط اضافه در ویرایشگر کد باقی می‌مانند. برای VPN خروجی یا گروه کاری موجود را انتخاب کنید؛ DIRECT و REJECT سرور VPN ایجاد نمی‌کنند.'
            ],
            [
                '附加地址与路由',
                '附加地址区域位于地理文件选项卡。导入支持 Xray JSON 规则、数组或以逗号分隔的片段，包括末尾逗号。可为所有地址选择同一操作，或保留规则中的路由。导入会在当前模板中添加独立规则；不支持的条件会使整个块被拒绝，不会被静默删除。每行输入一个域名、IP 或 CIDR，选择 DIRECT、REJECT 或已有的 VPN/自动选择路由。example.com 包括子域名，full:example.com 为精确匹配；也支持 keyword: 和 regexp:。域名与 IP 会生成独立规则，不要求同时匹配。规则位于地理文件及兜底规则之前，适合设置例外。\n\n这些规则属于当前模板：请保存模板并刷新客户端订阅，不会更改共享库文件。每块最多 20,000 个地址及 2 MiB 文本；更大的列表请上传为文件。带附加条件的复杂手动规则仍在代码编辑器中。使用 VPN 时请选择已有且可用的出站或分组；DIRECT 或 REJECT 不会创建 VPN 服务器。'
            ]
        ]
    ]
)

sections.push([
    'geofile-reference-consistency',
    [
        [
            'Проверка ссылок на категории',
            'При автоматической выдаче DAT панель проверяет ссылки GeoIP/GeoSite в массивах и строковых списках через запятую, включая правила DNS. Категория из ручного правила сопоставляется только с единственным подключённым источником; отсутствующая или неоднозначная категория останавливает выдачу вместо создания нерабочей конфигурации. Элементы массивов, включая regexp с запятыми, не разделяются. При заполнении хранилища выборок небольшая выборка включается в подписанную ссылку; если она не помещается в безопасный размер ссылки, сохраняется совместимая выдача полного DAT. Отключённая автоматизация ручные правила не изменяет.'
        ],
        [
            'Category reference checks',
            'Automatic DAT delivery checks GeoIP/GeoSite references in arrays and comma-separated StringLists, including DNS rules. A manual category is mapped only to a unique attached source; missing or ambiguous categories stop delivery instead of creating a broken configuration. Array elements, including regexps containing commas, are never split. When selection storage fills up, a small selection is included in the signed URL; selections exceeding the safe URL budget retain compatible full-DAT delivery. Disabled automation leaves manual rules unchanged.'
        ],
        [
            'بررسی ارجاع دسته‌ها',
            'تحویل خودکار DAT ارجاع‌های GeoIP/GeoSite را در آرایه‌ها و فهرست‌های رشته‌ای جداشده با ویرگول، از جمله قواعد DNS، بررسی می‌کند. دسته دستی فقط به یک منبع متصل و یکتا نگاشت می‌شود؛ دسته ناموجود یا مبهم به‌جای ساخت پیکربندی خراب، تحویل را متوقف می‌کند. عناصر آرایه، حتی عبارت منظم دارای ویرگول، تقسیم نمی‌شوند. با پرشدن مخزن انتخاب‌ها، انتخاب کوچک در پیوند امضاشده قرار می‌گیرد؛ انتخاب بزرگ‌تر از حد امن پیوند، تحویل سازگار DAT کامل را حفظ می‌کند. خاموش‌بودن خودکارسازی قواعد دستی را تغییر نمی‌دهد.'
        ],
        [
            '分类引用检查',
            '自动 DAT 分发会检查数组和逗号分隔字符串列表中的 GeoIP/GeoSite 引用，包括 DNS 规则。手动分类只能映射到唯一的已关联来源；缺失或歧义分类会停止分发，避免生成无法运行的配置。数组元素不会被拆分，包括含逗号的正则表达式。选择存储已满时，小型选择会包含在签名链接中；超过安全链接长度的选择仍使用兼容的完整 DAT 分发。关闭自动化不会修改手动规则。'
        ]
    ]
])

const addressWorkflowNotes = {
    ru: 'Дополнительные адреса и импорт находятся только на вкладке «Геофайлы». Кроме адреса на каждой строке можно вставить JSON-массив строк или строки в кавычках через запятую, включая фрагмент списка без квадратных скобок. Настоящие объекты правил импортируются отдельной кнопкой «Импорт». Для Xray JSON действие «Через хост» направляет выбранные адреса или категории файла через конкретный хост. Он должен быть доступен пользователю; действуют собственные ключи, ограничения и квоты этого хоста. Выбор не выдаёт дополнительный доступ и не подменяется DIRECT при недоступном хосте. Другие форматы используют свои существующие группы и маршруты. Пустая панель изменений после сохранения не отображается. При переходе на DAT старые ссылки geosite/geoip из других профилей используют категорию выбранного файла только при единственном совпадении; действие и порядок исходного правила сохраняются. Неизвестные или неоднозначные категории и собственные геоданные не подменяются.',
    en: 'Additional addresses and import are available only on the Geofiles tab. Paste one address per line, a JSON array of strings, or comma-separated quoted strings, including a fragment without brackets. Use Import for actual routing-rule objects. In Xray JSON, Via host routes selected addresses or file categories through a particular host. The host must be available to that user; its own credentials, restrictions and quotas apply. Selecting it grants no additional access and never falls back to DIRECT when unavailable. Other formats use their existing groups and routes. The empty changes panel disappears after saving. When switching to DAT, legacy geosite/geoip references in other profiles use a selected file category only when the match is unique; the original rule action and order remain intact. Unknown or ambiguous categories and custom geodata are never substituted.',
    fa: 'نشانی‌های اضافی و وارد کردن فقط در زبانه فایل‌های جغرافیایی قرار دارند. یک نشانی در هر خط، آرایه JSON رشته‌ها یا رشته‌های داخل گیومه با ویرگول، حتی بدون براکت، قابل ورود است. اشیای قواعد مسیریابی را با دکمه وارد کردن اضافه کنید. در Xray JSON گزینه «از طریق میزبان» نشانی‌ها یا دسته‌های فایل را از میزبان مشخص عبور می‌دهد. میزبان باید برای کاربر مجاز باشد و کلیدها، محدودیت‌ها و سهمیه خودش اعمال می‌شود؛ انتخاب آن دسترسی اضافی نمی‌دهد و هنگام نبود میزبان به DIRECT تغییر نمی‌کند. قالب‌های دیگر از گروه‌ها و مسیرهای موجود خود استفاده می‌کنند. پنل تغییرات خالی پس از ذخیره نمایش داده نمی‌شود. هنگام تغییر به DAT، ارجاع‌های قدیمی geosite/geoip در پروفایل‌های دیگر فقط با تطبیق یکتا به دسته فایل انتخاب‌شده وصل می‌شوند؛ عمل و ترتیب قانون حفظ می‌شود. دسته ناشناخته یا مبهم و داده جغرافیایی سفارشی جایگزین نمی‌شود.',
    zh: '附加地址与导入功能仅位于地理文件选项卡。支持每行一个地址、JSON 字符串数组，或不带方括号的逗号分隔引号字符串。实际路由规则对象请使用“导入”。Xray JSON 的“通过主机”可让地址或文件分类经过指定主机。用户必须有权使用该主机，并适用该主机自己的凭据、限制和配额；选择不会授予额外访问权限，主机不可用时也不会退回 DIRECT。其他格式使用各自已有的分组和路由。保存后不显示空的变更面板。 切换到 DAT 时，其他配置中的旧 geosite/geoip 引用仅在唯一匹配时使用已选文件的分类，保留原规则的操作和顺序。不会替换未知、歧义分类或自定义地理数据。'
}

const defaultSourceNotes = {
    ru: 'Стандартные GeoIP и GeoSite Loyalsoldier доступны в разделе «Стандартные геофайлы» дополнительных настроек. Открытие списка не запускает загрузку. Кнопка «Обновить стандартные файлы» скачивает отсутствующие файлы с GitHub или обновляет уже импортированные; они появляются в обычной библиотеке. Для каждого скачанного файла можно включить расписание и задать интервал от 15 минут до 30 дней; по умолчанию расписание выключено. Автоматическая проверка работает только при включённом общем переключателе. Неудачная загрузка сохраняет рабочую копию. Восстановление стандартных DAT для ранее управляемой подписки применяется и при ответе Base64. Автоматические профили запрещают повторную обрезку DAT приложением, чтобы используемые JSON категории не исчезали из скачанного файла.',
    en: 'Standard Loyalsoldier GeoIP and GeoSite sources are listed under Standard geofiles in additional settings. Opening the list does not download them. Update standard files downloads missing files from GitHub or refreshes existing imports; they appear in the ordinary library. Each downloaded file supports its own schedule from 15 minutes to 30 days, disabled by default. Scheduled checks run only while the master switch is on. Failed downloads retain the working copy. Previously managed subscriptions can recover standard DAT files through Base64 responses too. Automatic profiles disable repeated app-side DAT trimming so categories referenced by JSON are retained.',
    fa: 'منابع استاندارد GeoIP و GeoSite از Loyalsoldier در بخش فایل‌های جغرافیایی استانداردِ گزینه‌های بیشتر فهرست شده‌اند. بازکردن فهرست دانلود را شروع نمی‌کند. دکمه به‌روزرسانی، فایل‌های غایب را از GitHub دریافت یا فایل واردشده را تازه می‌کند؛ آن‌ها در کتابخانه عادی دیده می‌شوند. برای هر فایل دانلودشده می‌توان برنامه‌ای از ۱۵ دقیقه تا ۳۰ روز تعیین کرد که پیش‌فرض خاموش است. زمان‌بندی فقط با کلید اصلی روشن اجرا می‌شود. شکست دانلود نسخه سالم را نگه می‌دارد. بازیابی DAT استاندارد اشتراک مدیریت‌شده قبلی با پاسخ Base64 نیز انجام می‌شود. پروفایل خودکار برش دوباره DAT در برنامه را غیرفعال می‌کند تا دسته‌های مورد استفاده JSON حذف نشوند.',
    zh: '附加设置的“标准地理文件”列出 Loyalsoldier GeoIP 与 GeoSite 来源。打开列表不会下载文件。“更新标准文件”会从 GitHub 下载缺失文件或更新已有导入，文件出现在普通文件库中。每个已下载文件可设置 15 分钟至 30 天的独立更新间隔，默认关闭。定时检查仅在总开关开启时运行。下载失败会保留可用副本。曾受管理的订阅也可通过 Base64 响应恢复标准 DAT。自动配置会禁用应用再次裁剪 DAT，防止 JSON 引用的分类被删除。'
}

export function explainGeofileRefresh(articles) {
    const article = articles.find((item) => item.id === 'templates')
    if (!article) throw new Error('Missing templates article')
    const sizes = {
        ru: [
            'Автоматическая доставка и размер геофайлов',
            'При включённом JSON на базовой ссылке Throne 1.x начиная со стабильной 1.2.0 получает полный массив Xray JSON по своему User-Agent. Если клиент передаёт номер beta-сборки, поддержка начинается с 1.2.0-beta.5. Старые и нераспознанные версии сохраняют прежний формат. Явные /json и /v2ray-json выбирают конфигурацию даже с браузерным User-Agent. Это не включает специальные расширения или доставку DAT Happ/INCY для Throne; действуют обычные правила и бюджеты совместимых клиентов. Явные правила формата и запрета доступа сохраняются. Ручного переключателя доставки больше нет. Сначала все выбранные геофайлы преобразуются в правила. В INCY длинные списки без запятых сохраняются в поддерживаемой Xray строковой форме без потери условий. Для каждого итогового профиля отдельно действует настроенный порог условий (по умолчанию 20 000). DAT выбирается только для превысившего его профиля; остальные сохраняют встроенные правила. Независимый защитный предел — 900 000 байт после форматирования с четырьмя пробелами и раскрытия StringList; он может сработать раньше порога условий. Старого переключения при 90 КБ больше нет. Это запас совместимости панели, а не опубликованный точный лимит приложения. Несколько хостов не суммируются для этого сравнения; отдельный предел полного ответа 16 MiB сохраняется. Если один профиль слишком велик, поддерживаемые Happ/INCY получают объединённые DAT с отдельными именами категорий. Лимиты разворачивания правил также могут переключить доставку. Другие Xray-клиенты получают до 50 000 встроенных условий из файлов одного шаблона без заголовков Happ/INCY; настраиваемый порог относится только к автоматической DAT-доставке. В разделе «Геофайлы» → «Общий порог обычных правил» укажите от 1 до 250 000 адресов/условий (по умолчанию 20 000). Это общая настройка всех шаблонов, не количество строк JSON. После сохранения обновите подписку; шаблоны пересохранять не нужно. Независимые ограничения размера могут переключить доставку раньше. Ограничения компиляции, размера шаблона и полного ответа сохраняются; правила не обрезаются. Приложение должно поддерживать импорт полной JSON-конфигурации. Подписка со ссылками серверов не переносит маршрутизацию. v2rayTun использует собственный формат routing, а не профиль Happ/INCY. При включённом JSON на базовом адресе v2rayTun получает полную конфигурацию с этими правилами. Исключения хостов и явный запрет JSON в правилах выдачи продолжают действовать. Для sing-box/Mihomo/Clash/Stash небольшие наборы встроены, большие — удалённые; бинарный SRS всегда удалённый. Для совместимости старый Clash получает собственные наборы через загрузку. DIRECT, REJECT, группы и порядок правил сохраняются. Собственный routing и геоданные не перезаписываются: при конфликте и невозможности безопасной выдачи будет ошибка. Профиль использует название подписки из profile-title с переопределениями сквада, иначе домен подписки; короткий стабильный суффикс различает подписки с одинаковым именем. Старое поле downloadToClient принимается для совместимости, но больше не выбирает способ доставки. Интервал клиента действует только при удалённой доставке; загрузка на сервер имеет отдельное расписание.'
        ],
        en: [
            'Automatic geofile delivery and size',
            'With JSON enabled on the base link, Throne 1.x from stable 1.2.0 receives full Xray JSON arrays through its User-Agent. If a beta build is reported, support starts at 1.2.0-beta.5. Older or unrecognized versions keep their previous format. Explicit /json and /v2ray-json choose a configuration even with a browser User-Agent. This does not grant Throne special Happ/INCY extensions or DAT delivery; normal compatible-client rules and budgets apply. Explicit format choices and access denials remain effective. There is no manual delivery switch. All selected geofiles are first converted to inline rules. INCY receives long comma-free lists in lossless Xray StringList form. The configured condition threshold (20,000 by default) applies independently to each final profile. Only an oversized profile switches to DAT; other profiles retain inline rules. An independent 900,000-byte safety budget after four-space formatting and StringList expansion may apply earlier. The former 90 KB switching threshold has been removed. This is a panel compatibility reserve, not a documented exact application limit. Host profiles are not added together for this comparison. A separate 16 MiB full-response transport limit remains. If a profile is too large, supported Happ/INCY receive bundled DAT with isolated category names. Inline compilation limits can also trigger downloads. Other Xray clients receive up to 50,000 inline conditions across files in one template without Happ/INCY headers; the configurable threshold applies only to automatic DAT delivery. Under Geofiles → Shared inline rule threshold, enter 1–250,000 addresses/conditions (default 20,000). This is shared by all templates and counts entries, not JSON lines. Save and refresh the subscription; templates do not need to be saved again. Independent size limits may switch delivery earlier. Compilation, template-size and full-response bounds remain; rules are never truncated. The app must support full JSON configuration import. Server-link subscriptions do not carry routing. v2rayTun uses its own routing format, not a Happ/INCY profile. With JSON at the base address enabled, v2rayTun receives the full configuration with these rules. Host exclusions and an explicit JSON opt-out in response rules still apply. Small sing-box/Mihomo/Clash/Stash datasets are inline and large ones remote; binary SRS is always remote. Legacy Clash also downloads native providers for compatibility. DIRECT, REJECT, groups and routing order are preserved. Manual routing/geodata are not overwritten: incompatible oversized output fails explicitly. Profile names use the subscription profile-title, including squad overrides, or the subscription domain as fallback; a stable short suffix isolates identical names. Legacy downloadToClient is accepted but no longer chooses delivery. Client intervals apply only to remote delivery; server refresh has a separate schedule.'
        ],
        fa: [
            'تحویل خودکار و اندازه فایل جغرافیایی',
            'با فعال بودن JSON در لینک پایه، Throne 1.x از نسخه پایدار 1.2.0 آرایه کامل Xray JSON را با User-Agent خود دریافت می‌کند. اگر شماره بتا ارسال شود، حداقل نسخه 1.2.0-beta.5 است. نسخه قدیمی یا ناشناخته قالب قبلی را حفظ می‌کند. مسیرهای /json و /v2ray-json حتی با User-Agent مرورگر پیکربندی می‌دهند. این قابلیت افزونه‌ها یا دریافت DAT مخصوص Happ/INCY را به Throne نمی‌دهد و بودجه معمول حفظ می‌شود. قوانین صریح قالب و منع دسترسی معتبر می‌مانند. کلید انتخاب دستی روش تحویل حذف شده است. ابتدا قوانین همه فایل‌های انتخاب‌شده ساخته می‌شوند. فهرست‌های بلند INCY بدون ویرگول به قالب StringList در Xray تبدیل می‌شوند و شرطی حذف نمی‌شود. آستانه تعداد شرط (پیش‌فرض 20,000) برای هر پروفایل نهایی جداگانه است. فقط پروفایل بزرگ از DAT استفاده می‌کند؛ بقیه قوانین داخلی را نگه می‌دارند. سقف مستقل 900,000 بایت پس از قالب‌بندی چهار فاصله و بازکردن StringList ممکن است زودتر اعمال شود. آستانه قدیمی 90 KB حذف شده است؛ این حاشیه سازگاری پنل است، نه سقف رسمی برنامه. اندازه میزبان‌ها با هم جمع نمی‌شود. سقف انتقال کل پاسخ 16 MiB جداگانه باقی است. پروفایل بزرگ در Happ/INCY پشتیبانی‌شده از DAT ترکیبی با نام دسته‌های جدا استفاده می‌کند؛ محدودیت پردازش قوانین هم می‌تواند دانلود را انتخاب کند. کلاینت‌های دیگر Xray تا 50,000 شرط داخلی از فایل‌های یک قالب و بدون سربرگ Happ/INCY می‌گیرند؛ آستانه قابل تنظیم فقط برای تحویل خودکار DAT است. در فایل‌های جغرافیایی ← آستانهٔ مشترک قوانین، از 1 تا 250,000 آدرس/شرط وارد کنید (پیش‌فرض 20,000). این تنظیم برای همهٔ قالب‌ها است و خطوط JSON را نمی‌شمارد. ذخیره کنید و اشتراک را به‌روز کنید؛ ذخیرهٔ دوبارهٔ قالب لازم نیست. محدودیت مستقل حجم ممکن است زودتر تحویل را تغییر دهد. محدودیت کامپایل، اندازه قالب و پاسخ باقی است و قوانین بریده نمی‌شوند. برنامه باید ورود کامل JSON را پشتیبانی کند. اشتراک لینک سرورها مسیریابی را منتقل نمی‌کند. v2rayTun قالب routing مخصوص خود دارد، نه پروفایل Happ/INCY. با فعال بودن JSON در آدرس پایه، v2rayTun پیکربندی کامل با این قوانین را می‌گیرد. استثناهای میزبان و لغو صریح JSON در قوانین پاسخ همچنان اعمال می‌شوند. مجموعه کوچک sing-box/Mihomo/Clash/Stash داخلی و مجموعه بزرگ راه دور است؛ SRS باینری همیشه راه دور است. برای سازگاری، Clash قدیمی مجموعه بومی را دانلود می‌کند. عملکردها و ترتیب قوانین حفظ می‌شوند و routing یا داده جغرافیایی دستی بازنویسی نمی‌شود. نام از profile-title اشتراک با تنظیمات اسکواد، یا دامنه اشتراک گرفته می‌شود؛ پسوند کوتاه ثابت نام‌های یکسان را جدا می‌کند. downloadToClient قدیمی پذیرفته می‌شود ولی روش تحویل را تعیین نمی‌کند. فاصله کلاینت فقط برای دانلود است و تازه‌سازی سرور برنامه جدا دارد.'
        ],
        zh: [
            '地理文件自动交付与大小',
            '启用基础链接 JSON 后，Throne 1.x 从稳定版 1.2.0 起可通过自身 User-Agent 获取完整 Xray JSON 数组；若发送 beta 版本号，最低为 1.2.0-beta.5。旧版或未识别版本保持原格式。明确使用 /json 或 /v2ray-json 时，即使 User-Agent 被识别为浏览器也会返回配置。此功能不授予 Throne 专用 Happ/INCY 扩展或 DAT 交付能力，仍遵守普通兼容客户端规则及预算。明确格式选择和访问限制仍然生效。 不再提供手动交付开关。面板先将全部所选地理文件生成为内嵌规则。INCY 的大型无逗号列表使用无损 Xray StringList 格式。配置的条件阈值（默认 20,000）独立应用于每个最终配置。仅超限配置切换到 DAT，其他配置保留内嵌规则。四空格格式化及 StringList 展开后仍有独立的 900,000 字节安全预算，可能更早触发。旧 90 KB 切换阈值已移除；这是面板兼容性预留，并非应用官方精确限制。此检查不累加多个主机，整个响应仍有独立的 16 MiB 传输上限。配置过大时，受支持的 Happ/INCY 使用分类命名隔离的合并 DAT；内嵌处理限制也可能触发下载。其他 Xray 客户端可从一个模板的文件内嵌最多 50,000 个条件，不发送 Happ/INCY 头；可配置的阈值仅用于自动 DAT 交付。在地理文件 → 全局内联规则阈值中设置 1–250,000 个地址或条件（默认 20,000）。该设置适用于所有模板，统计的是条目而非 JSON 行数。保存后更新订阅即可，无需重新保存模板。独立大小限制可能提前触发切换。仍保留编译、模板大小和完整响应的限制，不截断规则。应用必须支持完整 JSON 配置导入。服务器链接订阅不携带路由。v2rayTun 使用自己的 routing 格式，而非 Happ/INCY 配置。启用基本地址 JSON 时，v2rayTun 会收到包含这些规则的完整配置。主机排除设置及响应规则中的明确 JSON 禁用仍然生效。sing-box/Mihomo/Clash/Stash 小型数据集内嵌，大型数据集远程加载；二进制 SRS 始终远程加载。为兼容旧版 Clash，原生规则集也采用下载方式。DIRECT、REJECT、分组及规则顺序均保留，不覆盖手动 routing 或地理数据。配置名称使用订阅 profile-title（包含小队覆盖），未设置时使用订阅域名，稳定短后缀用于隔离同名订阅。旧 downloadToClient 字段仍可读取，但不再控制交付方式。客户端间隔仅适用于下载，服务器刷新使用独立计划。'
        ]
    }
    article.sections.push({
        id: 'geofile-inline-size',
        ...Object.fromEntries(
            Object.entries(sizes).map(([language, [title, body]]) => [language, { title, body }])
        )
    })
    for (const [id, translations] of sections)
        article.sections.push({
            id,
            ...Object.fromEntries(
                ['ru', 'en', 'fa', 'zh'].map((language, index) => [
                    language,
                    {
                        title: translations[index][0],
                        body:
                            translations[index][1] +
                            (id === 'geofile-server-refresh'
                                ? '\n\n' + defaultSourceNotes[language]
                                : '') +
                            (id === 'geofile-manual-addresses'
                                ? '\n\n' + addressWorkflowNotes[language]
                                : '')
                    }
                ])
            )
        })
}
