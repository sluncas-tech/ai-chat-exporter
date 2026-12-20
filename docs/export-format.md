# Oddělený export konverzace a technických dat

Rozdělený export a projektový archiv podporují Codex. ChatGPT podporuje projektový archiv z vybraných otevřených karet přes spárované rozšíření. [Použití, formát a přejímka ChatGPT](chatgpt-project-archive.md).

## Cíl a motivace

Archivovat konverzace z lokálních i webových zdrojů v čitelném Markdownu včetně obrázků a příloh a současně uchovat dostupná původní technická data. Fulltextový vyhledávač má indexovat pouze konverzaci; technický záznam musí být dohledatelný vedle ní, nikoli součástí indexu. Exportér nemá být závislý na konkrétním vyhledávači.

Referencí je struktura exportu rozšíření ChatGPT Export. Cílem je podobná organizace souborů, nikoli nutně identický formát. Soukromé vzorky exportů nepatří do veřejného repozitáře.

## Cílová struktura

```text
Nazev-konverzace/
  Nazev-konverzace.md
  Nazev-konverzace.json       # nebo .jsonl podle zdroje
  Nazev-konverzace.metadata.json
  manifest.json
  images/
  files/
```

Prázdné adresáře mohou být vynechány. Všechny odkazy na uložené přílohy jsou relativní, přenositelné mezi Windows a ostatními OS. Stejné základní jméno spojuje MD, surová data a metadata. Kolize názvů řešit na úrovni celé složky, nikoli jednotlivých souborů. Zachovat export do složky i ZIP.

## Markdown

- Chronologická viditelná konverzace, uživatelské prompty a odpovědi AI včetně formátování, kódu a viditelných obrázků.
- Zachovat existující nadpisy rolí (You, Codex, Claude atd.) a oddělovače.
- Nezahrnovat technické bloky thinking, tool_use, tool_result, systémové instrukce ani skryté události. Viditelné textové odpovědi nesmí být odstraněny jen proto, že obsahují kód či citaci výsledku nástroje.
- Zachovat viditelné obrázky vytvořené nástrojem, i když původní odkaz pochází ze skrytého výsledku.
- Chybějící přílohy a neúplná historie musí být výslovně označeny.
- U webových konverzací exportovat aktivní větev; rozsah surových dat může být širší a musí být popsán v metadatech.

## Technický záznam

Uložit původní dostupná data poskytovatele, nikoli rekonstruovat z MD ani pouze serializovat ztrátový interní model. Zahrnout dostupné zprávy, identifikátory, časové údaje, vazby, parametry volání a výsledky nástrojů, technické události a metadata. Zachovat pořadí a strukturu zdroje. Nejde o zachytávání HTTP provozu ani o příslib dostupnosti neveřejných interních dat poskytovatele.

- Codex a Claude Code: preferovat JSONL; u vícedílných relací zachovat pořadí a původ jednotlivých částí, včetně podporovaných komprimovaných stránek.
- ChatGPT: původní dostupná struktura konverzace z API, včetně skrytých uzlů; přesně popsat případné omezení na aktivní větev nebo DOM fallback.
- OpenCode, Claude.ai a další: ověřit skutečně dostupná data a zvolit odpovídající formát; nepředstírat úplnost.
- Nevkládat autentizační hlavičky, cookies, tokeny ani samostatné autentizační soubory. Pokud je nutná bezpečnostní redakce zdrojových dat, označit ji v metadatech. Obsah může přesto obsahovat citlivé údaje; archiv je soukromý.
- Nezkracovat technické výsledky podle nastavení zkracování Markdownu.
- U velkých relací preferovat proudové čtení a zápis; nevytvářet zbytečné kopie ani nepřenášet celé velké soubory v jediné zprávě rozšíření.
- Surová data neměnit kvůli přepisování odkazů na přílohy; mapování původních referencí na lokální soubory evidovat v manifestu.

## Přílohy

Oddělit výběr a ukládání příloh od filtrování Markdownu. Viditelné obrázky ukládat do images/, ostatní soubory do files/. Přílohy dostupné pouze v technickém záznamu archivovat také, pokud je lze bezpečně získat; nemusí mít odkaz v MD. Zachovat deduplikaci a správné přípony podle skutečného typu. Manifest musí zachovat vazby i při deduplikaci a uvádět nedostupné přílohy. Zamezit úniku mimo cílovou složku při práci s názvy souborů.

## Metadata (návrh schématu v1)

```json
{
  "schema_version": 1,
  "source": "codex",
  "conversation_id": "...",
  "title": "...",
  "created_at": null,
  "updated_at": null,
  "exported_at": "...",
  "message_count": 30,
  "project_title": null,
  "raw_format": "jsonl",
  "exporter_version": "...",
  "export_formats": {"markdown": true, "raw_data": true},
  "history_status": "unknown",
  "history_basis": null,
  "warnings": []
}
```

Časy v ISO 8601, pokud jsou dostupné; neznámé údaje null. message_count znamená počet viditelných exportovaných zpráv. Technické počty případně samostatně. Doplnit rozsah větví, původ dat, případné redakce a omezení úplnosti. Hodnoty a názvy polí jsou návrh, upřesnit před implementací. Samostatný _capabilities.json zatím nezavádět.

## Manifest

Verzovaný manifest obsahuje relativní cesty, role souborů (conversation, raw, metadata, image, attachment), velikosti a SHA-256 uložených bajtů, mapování původních referencí příloh a stav neúspěšných stažení. Manifest nezahrnuje vlastní kontrolní součet. Musí být možné jednoznačně určit hlavní MD i tehdy, když files/ obsahuje další Markdownové dokumenty.

## Indexování (mimo rozsah implementace exportéru)

Indexovat hlavní MD identifikovaný manifestem; metadata používat pro filtrování podle projektu, zdroje a času. Neindexovat JSON/JSONL ani automaticky obsah files/ či images/. Výsledky vyhledávání mohou nabídnout otevření MD, technického záznamu a složky.

## UI a kompatibilita

Přidat režim Markdown + raw data (oddělené technické údaje). Zachovat stávající export a jeho nastavení. V novém režimu vypnout technické bloky v MD, zachovat oba účastníky a standardně přílohy. Náhled musí odpovídat skutečnému MD. Volbu zapamatovat obdobně jako ostatní nastavení. Uživatel musí vidět chyby a neúplnost; zrušený export nesmí být označen jako úplný.

## Výchozí stav kódu a místa zásahu

- src/generators/markdown.js: již podporuje includeThinking, includeTools, includeResults, repliesOnly.
- src/utils/sessionExport.js: lokální balení; aktuálně ukládá jen přílohy odkazované v MD, což je nutné v novém režimu změnit.
- src/parsers/codexJsonl.js, claudeJsonl.js, opencode.js: normalizovaný model; některé původní události jsou zahazovány. Pro surový export je nutná samostatná cesta ke zdroji.
- server/localSessions.js, server/claudeSessions.js, server/lineFiles.js: lokální zdroje a čtení; využít existující kontroly přístupu a podporu dlouhých relací.
- src/components/ExportWorkspace.jsx: nastavení, náhled a dávkový export.
- chrome-extension/chatgptConversation.js: activeMessages odfiltruje interní uzly před balením; surová data zachovat dříve.
- chrome-extension/background.js, exportTransport.js, offscreen.js: přenos a balení webového exportu; prověřit velké objemy, ukládání více souborů a rušení.
- Zachovat společné pomocné funkce pro názvy, přílohy a deduplikaci, pokud to architektura umožňuje. Neprovádět rozsáhlý refactoring bez důvodu.

## Etapy

1. Lokální export: nejprve Codex, následně Claude Code a OpenCode. MD + původní data + metadata + manifest + přílohy. Samostatná vývojová větev.
2. Windows: ověřit instalaci, spouštění, cesty a souběžný provoz s Codexem; případně přidat jednoduchý launcher. Server nesmí fungovat jako proxy ani měnit konfiguraci Codexu. Dosavadní audit ukazuje čtení indexu SQLite v režimu readOnly a lokální HTTP listener na 127.0.0.1; praktický test chybí.
3. Webový ChatGPT: archiv z vybraných karet, dostupná raw historie před filtrováním, Markdown aktivní větve a bezpečný lokální přenos. [Přejímka a omezení](chatgpt-project-archive.md).
4. Claude.ai a ostatní webové zdroje: audit dostupnosti dat, postupné rozšíření bez falešného příslibu úplnosti.

## Akceptační testy

- MD obsahuje všechny viditelné prompty a odpovědi ve správném pořadí, bez technických bloků.
- Raw zachovává dostupná volání, výsledky, identifikátory a pořadí; případná ztráta či redakce je označena.
- Vložený i nástrojem vytvořený viditelný obrázek se zobrazí offline; technická příloha je dohledatelná z manifestu.
- Chybějící příloha, neúplná historie, alternativní větev, poškozený záznam a zrušení exportu jsou korektně ošetřeny.
- Dlouhá vícedílná relace, deduplikace, kolize názvů, ZIP, dávkový export a přenositelné cesty fungují.
- Kontrolní součty odpovídají souborům; manifest jednoznačně označuje hlavní MD.
- Původní režimy a existující automatizované testy zůstávají funkční.
- Praktický test Windows s běžícím Codexem; žádné změny jeho konfigurace ani zápis do jeho historie.

## Otevřené otázky

- Přesný způsob zachování původu vícedílných JSONL a mapování příloh.
- Dostupnost úplných dat jednotlivých webových poskytovatelů a bezpečnostní redakce.
- Praktické ověření velkých exportů a Windows.
- Licence: v dosud prozkoumaném stromu nebyl nalezen LICENSE. Vyjasnit oprávnění k úpravám a distribuci před publikováním upravené verze.
- Pro testy používat anonymizované nebo syntetické vzorky.


## Druhá etapa: správa lokálního archivu podle projektů

Audit Windows 2026-12-20: state_5.sqlite obsahuje projects(id, name, metadata, position, created_at_ms, updated_at_ms), threads.project_id s FK na projects.id (ON DELETE SET NULL) a project_roots(project_id, position, path). Praktický test přejmenování AITokenLab a návratu původního názvu potvrdil zachování ID. Projekt identifikovat podle ID, nikoli názvu či cwd. Starší schémata bez těchto tabulek ponechat v původním režimu; neznámou příslušnost nezaměňovat za potvrzené NULL.

Cílová struktura: nastavitelný kořen archivu / poskytovatel / projekt / konverzace. Projekt má _project.json se source, project_id, title a verzí schématu. Metadata konverzace doplnit o project_id a project_title. Zachovat Unicode a diakritiku, ošetřit nepovolené znaky Windows, rezervované názvy, délku cest a kolize bez ohledu na velikost písmen.

Při opakovaném exportu vyhledat projekt a konverzaci podle ID v metadatech. Přejmenování projektu nebo konverzace promítnout do cest, přesun konverzace do jiného projektu řešit podle jejího ID. Aktualizovat manifest a relativní odkazy při změně názvů souborů. Při kolizi s cizím adresářem nepřepisovat; zvolit bezpečný odlišný název. Neodstraňovat archiv při smazání zdroje. Aktualizaci nejprve připravit a ověřit, zachovat dříve získané přílohy i při jejich pozdější nedostupnosti; při chybě ponechat původní archiv. Nejednoznačné či duplicitní identifikátory hlásit, nikoli automaticky slučovat. Existující exporty mimo nový kořen automaticky nepřesouvat.

V lokální aplikaci na `127.0.0.1` zvol **Export options → Export format → Codex project archive**. Do **Archive folder** zadej úplnou cestu k existující lokální složce. Aplikace si cestu i režim pamatuje v prohlížeči. Po výběru konverzací spusť **Save to project archive** nebo potvrď dávkový export. Volby **Markdown** a **Markdown + raw JSONL** dál ukládají původní samostatné exporty. Změna kořene založí archiv v nové složce.

```text
Archiv/
  Codex/
    Název projektu/
      _project.json
      Název konverzace/
        Název konverzace.md
        Název konverzace.jsonl
        Název konverzace.metadata.json
        manifest.json
        images/
        files/
    No project/
    Unknown project/
```

- `_project.json` obsahuje `schema_version`, `source`, `project_id`, `title` a `project_status`. Metadata konverzace mají `project_id`, `project_title` a `project_status`. Hodnota `unassigned` znamená výslovné nezařazení v Desktopu nebo NULL v nativním indexu bez dostupného důkazu o přiřazení v podporovaném schématu. Hodnota `unknown` označuje vazbu, kterou se nepodařilo ověřit. Tyto stavy mají samostatné složky. Konfliktní přiřazení zastaví export daného chatu. Při neznámé vazbě zůstane dříve zařazený export ve svém projektu.
- Lokální Codex Desktop může uchovávat přiřazení v tabulce `settings` databáze `.codex-global-state.sqlite`, i když je `threads.project_id` NULL. Aplikace čte oba indexy v režimu read-only. Podle ID chatu ověří lokální přiřazení a mapování dřívějšího ID Desktopu na nativní ID z tabulky `projects`. Nativní ID a název se používají v archivu. Ověřená vazba Desktopu opraví při dalším exportu dřívější chybné zařazení. Starší globální JSON může za databází Desktopu zaostávat. Jeho obsah se nečte. Tabulka `thread_attachments` do archivace nevstupuje.
- Pro názvy se používá Unicode, kolize se řeší bez ohledu na velikost písmen. Příliš dlouhé názvy se zkrátí podle délky kořene. Pro cizí složku se stejným názvem aplikace vybere volné jméno s číselnou příponou. Duplicitní ID a soubory uvnitř dřívějšího exportu, které chybí v jeho manifestu, vyžadují zásah před aktualizací.
- Aplikace před výměnou vytvoří novou verzi v dočasné složce uvnitř archivu a ověří její manifest, velikosti a SHA-256. Při chybě během výměny vrátí již provedené přesuny. Dávka ukládá jednotlivé chaty samostatně. Dříve uložené chaty zůstanou v archivu i při chybě nebo zrušení dalšího chatu. Zámek archivu brání souběžným zápisům dvou exportérů. Během exportu ponech obsah archivu bez ručních přesunů.
- Při nedostupné příloze se zkontroluje identita zdrojového záznamu, pozice přílohy uvnitř záznamu a SHA-256 uložených bajtů. Obnovenou přílohu označuje v manifestu příznak `recovered`. Dříve uložené verze bez použitelné aktuální reference zůstávají pod `images/` či `files/` se stavem `retained`. Přílohy bez dostupného zdroje nebo ověřené kopie mají stav `unavailable`. Archiv ukládá inline a lokální soubory. Vzdálené URL server nestahuje.
- Když je proces násilně ukončen během výměny, může zůstat složka `.archive-lock` a pracovní složka `.archive-…` uvnitř `Codex`. Nejprve ověř, že žádný exportér neběží, a zazálohuj složku `Codex`. Soubor `recovery.json` v pracovní složce uvádí původní a cílové cesty relativně k `Codex`. Podle stavu lze najít původní konverzaci v `old-chat`, původní složku projektu v `project` nebo jeho původní marker v `old-project.json`. Před odstraněním zámku obnov platnou strukturu a ověř, že jedno ID patří jedné složce.

Praktické výsledky první etapy: uživatel potvrdil testy, lint, build, dávkový export a čitelný MD na Windows; vzorek přibližně 90 kB MD a 23 MB JSONL. Některé dočasné obrázky ze schránky nedostupné i v Codexu. Evidence těchto příloh v manifestu dosud neověřena. Přechodná chyba načítání zmizela po restartu; příčina nepotvrzena.
