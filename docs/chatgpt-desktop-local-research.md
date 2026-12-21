# 4A – Lokální data desktopové aplikace ChatGPT na Windows

Průzkum [#7](https://github.com/sluncas-tech/ai-chat-exporter/issues/7), Windows zadavatele, 21. prosince 2026.

**Doporučení: nepokračovat s adaptérem pro lokální profil desktopového ChatGPT.** Ve veřejné dokumentaci OpenAI se nepodařilo doložit podporované lokální rozhraní pro historii ChatGPT ani oprávnění k programovému čtení synchronizovaných konverzací z profilu. Přítomnost úplných cloudových konverzací na disku se nepodařilo potvrdit. Nejbližší doložená cesta je ručně vyžádat oficiální export a zpracovat doručený ZIP lokálně.

## Instalace a význam lokálních dat

- **Instalace na tomto stroji.** Windows 11 Home 26H2, sestavení 26300.10251, x64. `Get-AppxPackage -Name OpenAI.Codex` identifikoval balíček Microsoft Store `OpenAI.Codex`, verzi `26.1215.5372.0`, rodinu `OpenAI.Codex_2p2nqsd0c76g0` a podpis typu `Store`. Manifest uvádí hlavní aplikaci `ChatGPT` s binárkou `app/ChatGPT.exe`. Tuto cestu měl i běžící proces, jehož podpis Authenticode od OpenAI OpCo, LLC byl platný. Souborové údaje uvádějí produkt `Codex` a verzi `159.0.8154.113`. Pro reprodukci používat verzi balíčku. Starší dokumentace Windows aplikace uvádí odlišný identifikátor ve Store, zatímco současná dokumentace Windows výslovně popisuje společnou aplikaci a uvádí `9PLM9XGG6VKS`. [Starší aplikace pro Windows](https://help.openai.com/en/articles/9982051-using-the-chatgpt-windows-app) · [Současná aplikace pro Windows](https://learn.chatgpt.com/docs/windows/windows-app)
- **ChatGPT v cloudu.** Zobrazení již existujícího chatu v desktopové aplikaci potvrzuje přístup k chatu v daném účtu podle pozorování zadavatele. OpenAI dokumentuje synchronizaci cloudových konverzací Work mezi webem, mobilem a desktopem. Dokumentace neuvádí způsob uložení jejich přepisu na disku ani rozsah dostupný při studeném startu offline. [Přechod na novou desktopovou aplikaci](https://help.openai.com/en/articles/20001276-moving-to-the-new-chatgpt-desktop-app)
- **ChatGPT používající místní počítač.** Desktop může s oprávněním pracovat se soubory v uživatelem vybrané složce. Dokumentovaný režim synchronizace lokální práce může zpřístupnit stejnou konverzaci přes web či mobil. Kroky využívající připojený počítač vyžadují jeho dostupnost online. Místní pracovní soubory a výstupy mají jiné pokrytí než historie konverzací. [Chat a Work](https://help.openai.com/en/articles/20001733-bringing-chat-and-work-together-in-chatgpt) · [Local work sync](https://help.openai.com/en/articles/20001548-agent-security-and-local-work-sync-in-chatgpt)
- **Lokální Codex.** Rozhraní Codex běží v téže aplikaci a má vlastní historii. OpenAI dokumentuje `CODEX_HOME` s výchozím `~/.codex` pro stav Codexu včetně relací. Exportér využívá lokální relace a indexy Codexu prostřednictvím [server/localSessions.js](../server/localSessions.js) a [server/codexIndex.js](../server/codexIndex.js). Jejich přítomnost vypovídá o Codexu. [Historie Codexu v desktopové aplikaci](https://help.openai.com/en/articles/20001276-moving-to-the-new-chatgpt-desktop-app) · [CODEX_HOME](https://learn.chatgpt.com/docs/config-file/environment-variables)

## Inventura metadat

Microsoft dokumentuje strukturu `%LOCALAPPDATA%\Packages\<rodina balíčku>` a obecné kategorie `LocalState` a `LocalCache`. Pro ChatGPT jsem nenašel dokumentovaný adresář ani schéma historie účtu určené k importu. Uvedené cesty jsou relativní ke kořeni balíčku `OpenAI.Codex_2p2nqsd0c76g0`, kromě výslovně označeného `CODEX_HOME`. [Úložiště aplikací ve Windows](https://learn.microsoft.com/en-us/windows/uwp/get-started/fileio-learning-track) · [Chování zabalených desktopových aplikací](https://learn.microsoft.com/en-us/windows/uwp/porting/desktop-to-uwp-behind-the-scenes)

| Umístění | Pozorování |
| --- | --- |
| `LocalState` | Dva soubory přímo pod adresářem, celkem 0 B podle metadat. Jejich účel se neprověřoval. |
| `TempState` | Při kontrole prázdný. |
| `LocalCache\Local\Codex` | Jeden podadresář `Logs`, bez přímých souborů. Dovnitř logů se nevstupovalo. |
| `LocalCache\Roaming\Codex` | Jeden podadresář, bez přímých souborů. Kontrola přímo zadaných běžných názvů, například `Cache`, `IndexedDB` a `Local Storage`, zde nic nenašla. Vnořené profily se neprocházely. |
| `CODEX_HOME` (zde výchozí) | Přítomny adresáře `sessions` a `archived_sessions`. Známé soubory Codexu `.codex-global-state.sqlite` a `state_5.sqlite` měly 872 448 B a 4 997 120 B. Typ vychází z přípon a ze stávajícího adaptéru. |

Použité kontroly četly metadata položek přes `Get-Item` a souhrn přímých potomků přes `Get-ChildItem`. Odkazy a přesměrování ve výčtu se nepoužily. Obsah souborů, databází, úložišť přihlášení ani chráněných dat se neotevíral. Dva snímky za běhu procesu v 22:16:39 a 22:16:49 CET ukázaly stejné velikosti a časy zápisu obou známých databází Codexu. Během měření nebyl řízeně otevřen cloudový testovací chat. Změny vyvolané ručním používáním ChatGPT a studený offline start proto zůstávají neověřené.

## Přípustnost

- Evropské podmínky pro jednotlivce ve znění aktualizovaném 16. ledna 2026 mezi omezeními používání služeb uvádějí automatickou nebo programovou extrakci dat či výstupu. Samostatně upravují vlastnictví vstupu a výstupu. Pro zamýšlený přístup k desktopovému profilu nebylo ověřeno výslovné oprávnění ani dokumentovaná exportní cesta. Možnost soubor přečíst či pracovat offline sama o sobě takové oprávnění nedokládá. [Europe Terms of Use](https://openai.com/policies/eu-terms-of-use/)
- U spravovaného účtu je třeba vycházet z příslušné smlouvy. Veřejná OpenAI Services Agreement v § 3.3 omezuje extrakci ze služeb na způsoby, které služby povolují. Dostupnost samoobslužného exportu se liší podle účtu a nastavení prostoru. [OpenAI Services Agreement](https://openai.com/policies/services-agreement/) · [Data controls](https://help.openai.com/en/articles/7730893-data-controls-in-chatgpt)
- Oficiální cestou pro způsobilé účty je žádost v nastavení ChatGPT nebo přes Privacy Portal. Stažení vyžaduje službu, následné čtení už dodaného ZIPu může proběhnout offline. OpenAI dokumentuje lokální prohlížeč obsahu ZIPu a JSON s konverzacemi. Právo na přístup a přenositelnost popisuje samostatně v zásadách ochrany osobních údajů. [Postup exportu](https://help.openai.com/en/articles/7260999-exporting-your-chatgpt-history-and-data) · [EU Privacy Policy](https://openai.com/policies/eu-privacy-policy/)

## Dostupnost a úplnost

| Položka | Místní profil desktopového ChatGPT | Oficiální ZIP ChatGPT |
| --- | --- | --- |
| Text konverzace | Uložení úplného textu ve studeném stavu neověřeno. | Historie a konverzace v JSON jsou dokumentované. |
| Stabilní ID a čas změny | Nedoloženo. | Stabilita ID mezi exporty a význam času změny vyžadují porovnání dvou vzorků. |
| Projekty a vazby | Nedoloženo. | Identifikátory projektů a vazby je třeba ověřit na projektovém a nezařazeném chatu. |
| Archivované chaty | Nedoloženo. | Rozsah ověřit na předem známém archivovaném chatu. |
| Aktivní větev | Nedoloženo. | Na chatu s editovanou zprávou porovnat aktivní větev v UI s dodanými daty. |
| Obrázky a přílohy | Nedoloženo. | OpenAI dokumentuje zobrazení dodaných souborů. Pokrytí konkrétních příloh, jejich binární data a vazbu na zprávu ověřit samostatně. |
| Úplnost účtu či prostoru | Viditelnost jednoho chatu nevypovídá o pokrytí účtu. | Dokumentace uvádí historii a další způsobilá data. Úplnost ověřit proti známým kategoriím a rozsahu účtu. |

Skutečný ZIP v tomto kole nebyl poskytnut ani vyžádán. Před vyhodnocením konkrétních chatů je u desktopového profilu rozhodující nedoložené oprávnění. Programová extrakce cloudové cache se neprováděla. [Popis obsahu ZIPu](https://help.openai.com/en/articles/7260999-exporting-your-chatgpt-history-and-data)

## Ruční offline test

Test provést mimo tento běh Codexu, protože zahrnuje úplné ukončení jeho hostitelské aplikace a odpojení počítače. Použít stejný účet a prostor při všech pozorováních.

1. Připravit ve webovém ChatGPT dva běžné netajné testovací chaty A a B s různými snadno rozpoznatelnými testovacími texty. Zaznamenat, zda byly před testem vidět v desktopovém seznamu. A ručně otevřít v desktopu online a ověřit text. B v desktopu ponechat neotevřený. Pokud se sledují i změny na disku, srovnat před otevřením A a po něm souhrny stejných položek z inventury, pouze počet, velikost a čas změny.
2. Úplně ukončit ChatGPT běžnou volbou ukončení, případně i z oznamovací oblasti. Ve Správci úloh zkontrolovat, že `ChatGPT.exe` skončil. Odpojit Wi-Fi i Ethernet a vypnout případné mobilní připojení. Spustit ChatGPT z nabídky Start. Přihlašovací relaci ani místní soubory neměnit.
3. Zaznamenat, zda se aplikace spustí, zda se zobrazí seznam a zda lze otevřít A a B. U každého použít hodnoty **nic / pouze název / částečný přepis / celý testovací přepis**. Pokud je přihlášení nutné už pro start, zapsat přesnou fázi selhání. Poté obnovit připojení, případně aplikaci znovu spustit a ověřit, že se oba chaty normálně otevřou online. Do issue stačí verze a výsledky A/B bez jejich textu, ID či snímků osobního účtu.

| Výsledek po studeném startu offline | Co lze vyvodit |
| --- | --- |
| A má přepis, B nikoli | Důkaz místní dostupnosti otevřeného vzorku. Odpovídá cache načteného chatu. |
| A i B mají přepis | Důkaz místní dostupnosti obou vzorků i bez dřívějšího ručního otevření B v aplikaci. Úplná synchronizace účtu vyžaduje další důkazy. |
| Vidět pouze názvy | Rozhraní má k dispozici část údajů pro seznam. Je to slučitelné s místním indexem a vzdáleným načítáním přepisu. |
| Start, přihlášení nebo otevření selže | Offline přístup v tomto scénáři není prokázán. Načítání může potřebovat síť nebo může UI vyžadovat ověření relace. Z výsledku nelze určit, zda jsou místní data přítomná. |

## Dopad na Exporter

| Zdroj | Závěr pro společný archiv |
| --- | --- |
| Desktopový profil ChatGPT | Pro zdrojový adaptér chybí doložený vstup a verzované schéma. Rozsah účtu a stabilní identita záznamů jsou neověřené. |
| Ručně dodaný oficiální ZIP | Kandidát na samostatný lokální vstup. Exporter by mohl pracovat výhradně s uživatelem vybraným souborem bez spojení s OpenAI. Nejprve ověřit malý povolený vzorek a porovnat dva exporty stejného účtu. |
| [PoC #6](chatgpt-auto-archive-research.md) | Na syntetické fixture ověřuje cestu přes MV3, párovací API a archiv. Skutečné pokrytí účtu ani oprávnění k živé automatizaci z PoC neplynou. Varianta desktopového profilu zatím tento zdroj nenahrazuje. |

Pro případný ZIP adaptér oddělit čtení zdroje, rozsah inventáře a normalizaci záznamů od zápisu archivu. Po ověření mapování identity chatu, pracovního prostoru, projektu, větve a příloh lze znovu použít [přípravu archivu ChatGPT](../server/chatgptArchive.js), [společný projektový zápis](../server/projectArchive.js) a [stávající formát](export-format.md). Ponechat jeho validaci cest, staging a ochranu dříve uložených dat. Používat čas zdrojové změny jen s ověřeným významem a při chybějících položkách uchovat existující archiv. Dokud je identita účtu nebo prostoru nejasná, neztotožňovat záznamy s těmi z jiného zdroje.

Další průzkumné kolo může ověřit ZIP na testovacím účtu s několika známými chaty a přílohami, bez zápisu do ostrého archivu. K desktopovému adaptéru se vrátit po doložení podporovaného rozhraní nebo konkrétního oprávnění. Toto kolo zahrnuje pouze dokumentaci, bez zahájení 4B.
