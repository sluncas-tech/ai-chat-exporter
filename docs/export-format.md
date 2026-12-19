# Oddělený export konverzace a technických dat

Stav: návrh před implementací, 2026-12-19.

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
3. Webový ChatGPT: zachovat dostupná surová data před filtrováním, ověřit aktivní větev, stránkování a fallback.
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
- Návrh není implementace; žádné testy zatím nebyly spuštěny. Pro testy používat anonymizované nebo syntetické vzorky.
