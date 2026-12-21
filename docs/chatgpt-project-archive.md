# Projektový archiv ChatGPT

Projektový archiv ukládá vybrané otevřené konverzace do složky `ChatGPT` ve stejném kořeni jako `Codex`. Čtení probíhá přes stávající relaci ve webovém ChatGPT. Samostatný export do Downloads je výchozí režim rozšíření. Dokument [technického průzkumu](chatgpt-archive-research.md) popisuje podklady k návrhu.

## Povolení zápisu a první export

1. Ukonči případnou starší instanci exportéru. Spusť lokální aplikaci a otevři **Browser chats** na `http://127.0.0.1:4179/ai-chat-exporter/`. Pokud používáš jiný lokální port, použij stejný port i v rozšíření.
2. V rozšíření otevři **ChatGPT project archive** a zkopíruj **Installation ID**. V lokální aplikaci zadej toto ID a absolutní cestu k existující složce. Pro společný archiv zvol stejnou složku jako pro Codex. Klikni na **Create pairing code**.
3. Přenes kód do popupu rozšíření a klikni na **Pair**. Povol přístup k numerickému loopbacku. Kód platí pět minut a lze ho použít jednou. Spárování je v paměti místní aplikace a v dočasném úložišti rozšíření. Po restartu aplikace nebo prohlížeče je potřeba spárovat znovu.
4. Vyber karty s běžnými chaty ChatGPT, zaškrtni **Save selected ChatGPT chats to the local archive** a spusť export. U více karet potvrď dávku. Po vypnutí volby můžeš dál používat běžné stahování do Downloads i bez místní aplikace.
5. Kdykoli v lokální aplikaci použij **Revoke pairing**. Další zápisy této instalace se zamítnou. Rozpracovaný přenos se zruší, již potvrzené chaty zůstanou v archivu. Oprávnění k loopbacku lze odebrat i v nastavení rozšíření.

## Identita a historie

- Úspěšná odpověď musí obsahovat stejné `conversation_id` jako vybraná karta. Server ověří viditelnou větev z dodaných dat a pořadí identifikátorů zpráv. Při změně dokumentu nebo chybě API se archiv odmítne.
- U projektu se vyžaduje ověřený tvar `g-p-…`, `gizmo_type: "snorlax"`, shoda `gizmo_id` a `conversation_template_id` a jednoznačný název podle ID ve chvíli exportu. Rozhodují pole první stránky. Na pokračování se posuzují výhradně skutečně přítomná pole, jejichž odlišné hodnoty znamenají rozpor. Chybějící pole na pokračování jsou běžná.
- Sidebar se čte v přihlášené kartě. Pokud je v časování dostupný známý požadavek na sidebar, rozšíření použije jeho ověřenou cestu a omezený parametr `conversations_per_gizmo`. Dřívější postup vyžadoval existující záznam časování a odstraňoval všechny parametry. Nyní lze použít i pevnou cestu k témuž sidebaru, pokud záznam chybí nebo jeho katalog nepomohl. Rozšíření nepokračuje za odmítnutím přístupu ani při omezení služby. Chybějící položka v katalogu neprokazuje, že je chat bez projektu. Přenáší se jen vybraný název a diagnostický kód. [Časování zdrojů v prohlížeči](https://developer.mozilla.org/en-US/docs/Web/API/Performance/getEntriesByType).
- Pokud se ověřilo ID, ale chybí název, metadata používají stav `unknown` a uchovají ID v `observed_project_id`. Pole `project_resolution` a stavový log rozlišují například `sidebar_project_missing` (ID v katalogu chybí), `sidebar_name_missing`, `sidebar_access_denied` a `history_project_conflict`. Do diagnostiky se nevkládá tělo odpovědi, URL ani přihlašovací údaje. Dříve zařazený chat při těchto stavech zůstane ve svém projektu.
- **No project** vyžaduje výslovný `null` ve všech třech polích v ověřené odpovědi. **Unknown project** označuje neověřené členství. Pokud už je chat v konkrétním projektu, při `unknown` se jeho aktualizace zastaví. Ověřená změna členství nebo přejmenování se projeví při opakovaném exportu stejného ID.
- Pod `ChatGPT/_workspace.json` je otisk identity uživatele a prostoru z relace. Jedna složka `ChatGPT` přijímá jeden ověřený prostor. E-mail a původní identifikátory účtu se do archivu nepředávají. Pokud se prostor nepodaří určit, export se zastaví.
- `*.md` obsahuje viditelnou aktivní větev a relativní odkazy na místní přílohy. `*.json` obsahuje původní dostupná datová těla buď v `pages` v pořadí získání, nebo v `graph`, pokud server poskytl graf. Archiv nezískává další varianty ani seznam celého účtu. Metadata popisují rozsah a náhradu chybějícího `current_node`. Starší, kratší nebo užší snímek nepřepisuje silnější uloženou verzi.
- Ze struktury raw se odstraňují data autentizace, vybrané identifikační údaje a kurzory. Podepsané adresy se odstraňují a ostatní webové adresy se ukládají bez dotazů a fragmentů. Obsah konverzace a uživatelem nahrané soubory mohou obsahovat citlivé údaje, které nelze spolehlivě rozpoznat automaticky. Chraň celý archiv včetně raw.
- `manifest.json` uvádí role, velikosti a SHA-256 souborů a stav příloh. Předchozí kopie se použije pouze při shodě identity zdrojového souboru a zprávy a ověření dříve uložených bajtů. Při nedostupnosti bez ověřené kopie se do Markdownu doplní značka a manifest eviduje nedostupnou položku. Zmizení zdrojového chatu jeho archiv neodstraní.

## Přenos, limity a obnova

API `/api/chatgpt-archive/v1/` naslouchá jen na `127.0.0.1`. Správa párování přijímá stejný lokální origin. Import vyžaduje přesný origin schválené instalace a lokální párovací údaj. Chrome host oprávnění je volitelné pouze pro numerický loopback a klient odmítá přesměrování a vynechává cookies. Server čte jen jednotlivé části uploadu. Klient neurčuje cesty a server nestahuje zdrojové adresy ani nepředává autentizační údaje ChatGPT.

Dávka má nejvýše 25 chatů. Běží nejvýše jeden přenos chatu na instanci serveru. Pořadí bloků (nejvýše 1 MiB) a SHA-256 celé zásilky se ověřují. Opakování identického bloku nebo dokončeného požadavku v jedné relaci nepublikuje další kopii. Limity na chat jsou 64 MiB pro zásilku, 24 MiB raw, 400 stránek, 20 000 zpráv a 256 příloh. Limit jednotlivých médií je 16 MiB a úhrn získaných bajtů 40 MiB. Výsledek závisí i na velikosti base64 v zásilce. Lokální požadavky mají omezené opakování a časové limity. Nečinný upload vyprší po dvou minutách.

Server nejprve ověří zásilku, poté připraví a zkontroluje novou archivní verzi pomocí společného zámku a stagingu. Při výpadku znovu spusť export stejného chatu do stejného kořene. Pokud restartovala místní aplikace, nejprve obnov párování. Při násilném ukončení může v kořeni zůstat pracovní složka `.chatgpt-upload-…`. Odstranit ji lze po ověření, že žádný exportér neběží. Pro případný zbytek zámku a pracovní složky v `ChatGPT` použij [postup obnovy archivu](export-format.md#druhá-etapa-správa-lokálního-archivu-podle-projektů) analogicky ke složce `Codex`.

## Praktická přejímka

V izolovaném Chromium MV3 ve Windows prošel skutečný přenos 4,4 MiB ze skrytého dokumentu, kontrola původu workeru, párování se serverem, zápis archivu a zamítnutí po odvolání. Použita byla syntetická data a lokální host oprávnění připravené v testovacím manifestu. Produkční dialog volitelného oprávnění, aktuální živé odpovědi ChatGPT a další OS tento test nepokrýval.

Pro zopakování hlášeného případu načti tuto verzi rozšíření, spusť aktuální lokální server a znovu je spáruj. Opakovaně exportuj stejný projektový chat do téhož kořene, nejprve z již otevřené karty a poté po běžném obnovení stránky. Ověř v metadatech `raw_page_count`, `project_status: "assigned"` a `project_resolution: "sidebar_project_verified"`. Dřívější chybná složka tohoto chatu pod `Unknown project` má po úspěšné opravě zmizet. Pokud název znovu nebude dostupný, pro hlášení postačuje samotný kód `project_resolution` ze stavového logu nebo metadat.

V přihlášeném testovacím profilu s rozšířením z této větve ověř:

1. Spáruj rozšíření, vyexportuj projektový i nezařazený chat z různých oken a zopakuj dávku. Zkontroluj české názvy, správné kontrakty metadat a absenci duplicit. Přejmenuj vlastní testovací projekt i chat, přesuň jej do jiného projektu a poté vyřaď. Po každé změně exportuj do stejného kořene a ověř každou cestu a stav členství. Pro chybějící katalog ověř, že dříve zařazený chat zůstane v projektu.
2. Exportuj delší existující chat s editací, uploadem, generovaným obrázkem a souborem. Ověř začátek a konec MD, rozsah raw, SHA-256, relativní odkazy offline a nepřítomnost použitých autentizačních údajů. Na později nedostupné příloze zopakuj export a ověř stejný kontrolní součet staré kopie nebo jasný stav nedostupnosti.
3. Vypni server nebo odmítni oprávnění. Přepni na standardní **Export Selected Chats** a ověř Downloads. Znovu spáruj a během delší dávky zruš přenos, případně restartuj worker nebo server. Ověř, že nedokončený chat nepřepsal starou kopii a další export funguje. Nakonec odvolej párování a ověř, že další archivní zápis selže.
4. Sdílej pouze anonymizované výsledky. Pro další podporovaný OS zopakuj párování, dávku a ověření souborů.
