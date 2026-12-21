# 4A – Historie ChatGPT přes CLI a Codex App Server

Průzkum [#8](https://github.com/sluncas-tech/ai-chat-exporter/issues/8) z 21. prosince 2026. Výchozí stav `auto-archive` byl lokálně čistý a shodný s větví na GitHubu, obojí na [`64a4e39`](https://github.com/sluncas-tech/ai-chat-exporter/commit/64a4e395c9b90ccddb5c4f2f923ca8edf33fe789).

**Závěr pro webový ChatGPT.** Ve veřejné dokumentaci OpenAI se nepodařilo doložit podporované rozhraní CLI ani App Serveru pro inventář a čtení už existujících běžných webových chatů. Chybí také doložené oprávnění k živému programovému testu. Pro společný archiv má smysl jako další samostatný průzkum prověřit oficiální ZIP. Pro lokální Codex lze App Server dál posuzovat jako doplněk inventáře a čtení viditelných zpráv.

## Instalace a CLI

`Get-Command -All` našel v PATH `codex.exe` v prostředcích balíčku Microsoft Store `OpenAI.Codex` verze `26.1215.5372.0`. Authenticode ověřil platný podpis OpenAI OpCo, LLC. `codex --version` vrátil `codex-cli 0.179.0-alpha.5.1`. Samostatné příkazy `chatgpt` a `openai` vyhledávání v PATH nenašlo. Pro test se použil Node.js `26.13.0`. Ve veřejném changelogu je stabilní vydání `0.179.0` z 17. prosince 2026. Výsledky nápovědy, schématu a zkoušky níže platí pro instalovaný build. [Windows aplikace](https://learn.chatgpt.com/docs/windows/windows-app) · [Changelog](https://learn.chatgpt.com/docs/changelog) · [Vydání 0.179.0](https://github.com/openai/codex/releases/tag/rust-v0.179.0)

| Rozhraní | Stav a důkaz |
| --- | --- |
| `codex exec --json`, `codex exec resume` | Ověřeno v nápovědě. `--json` posílá události neinteraktivního běhu jako JSONL na stdout. `resume` navazuje na existující relaci Codexu. Běh modelu se netestoval. |
| `codex cloud`, `codex cloud list` | Ověřeno v instalované verzi. Obě volání s `--help` skončila kódem 2 a chybou `unrecognized subcommand 'cloud'`. Changelog 0.175.0 uvádí odstranění starého `codex cloud` i `codex apply`. |
| `codex exec --cloud --json`, `codex resume --cloud` | Ověřeno v nápovědě a changelogu. První spouští neinteraktivní práci v Codex Cloud a streamuje události. Druhý otevírá existující relaci Codex Cloud. Pro novou relaci lze zvolit uložené prostředí přes `--env`. Živá cloudová relace se neotevírala. |
| `codex resume [SESSION_ID] [PROMPT]` | Ověřeno v nápovědě. Výchozí režim je interaktivní výběr. `--last` vybírá nedávnou relaci, `--all` rozšiřuje výběr podle nápovědy konkrétního buildu. Práce se neobnovovala. |
| `/agents`, `codex agents` | Příkaz ověřen v nápovědě, slash varianta v dokumentaci. Interaktivní přehled pro procházení relací a přepínání agentů na sdíleném serveru. Changelog 0.179.0 popisuje i připínání úloh Codex Cloud v tomto přehledu. TUI se prakticky netestovalo. |
| `codex app [PATH]` | Ověřeno v nápovědě a dokumentaci. Dokumentovaný spouštěč společné aplikace. Na Windows CLI vypíše předanou cestu k otevření. Ve zveřejněném popisu nemá exportní příkaz. Aplikace se pro zkoušku z CLI nespouštěla. |
| Hooky | Ověřeny dokumentované události životního cyklu Codexu, např. `SessionStart`, `PreToolUse`, `PostToolUse` a `Stop`. Volání `hooks/list` v izolovaném App Serveru vrátilo `data`. Hooky nebyly instalovány ani spuštěny. Dokumentace výslovně nebere formát `transcript_path` jako stabilní rozhraní hooků. |

[Referenční příručka CLI a TUI](https://learn.chatgpt.com/docs/developer-commands?surface=cli) · [Changelog](https://learn.chatgpt.com/docs/changelog) · [Hooky](https://learn.chatgpt.com/docs/hooks)

**Rozsah jednotlivých služeb.** Lokální Codex má uložené relace v prostředí Codexu. Codex Cloud provozuje úlohy v cloudovém prostředí pro práci s kódem a repozitáři. Sdílený nebo vzdálený App Server obsluhuje prostředí Codexu, ke kterému se klient připojí. Work označuje agentní funkce v ChatGPT, které se podle aktuální nápovědy přesouvají do společného chatu. Desktopová aplikace sdružuje ChatGPT a Codex v jednom okně. Referenční příručka výslovně vymezuje povely Codexu mimo webové ChatGPT. Přihlášení stejným účtem ani zobrazení historie v desktopu nerozšiřuje dokumentovaný rozsah protokolu. [Codex Cloud](https://learn.chatgpt.com/docs/cloud) · [App Server](https://learn.chatgpt.com/docs/app-server) · [Společná desktopová aplikace](https://help.openai.com/en/articles/20001276-moving-to-the-new-chatgpt-desktop-app) · [Chat a Work](https://help.openai.com/en/articles/20001733-bringing-chat-and-work-together-in-chatgpt) · [Rozsah příkazů](https://learn.chatgpt.com/docs/developer-commands?surface=cli)

## App Server a praktická zkouška

App Server je dokumentované experimentální rozhraní pro klienty Codexu. `codex app-server --listen stdio://` komunikuje zprávami JSON po řádcích na stdin a stdout. Klient nejprve vyšle jeden požadavek `initialize`, počká na odpověď a pošle notifikaci `initialized`. Verzi protokolu pro konkrétní binárku lze ověřit přes `codex app-server generate-json-schema --out <adresář>` nebo `codex app-server generate-ts --out <adresář>`. Pro tuto zkoušku se vygenerovalo výchozí JSON schéma, bez `--experimental`. [Protokol a inicializace](https://learn.chatgpt.com/docs/app-server)

Test spustil samostatný proces přes stdio s novým `CODEX_HOME`, izolovanými cestami profilu, pracovním adresářem mimo repo a omezenou sadou předaných proměnných. Dvě aktivní a jedna archivovaná relace byly vytvořeny jako syntetické soubory Codex JSONL. Každý obsahoval dvě kola. Test používal čtecí metody a při konci porovnal obsah souborů se vstupem. Server mohl zapisovat vlastní stav do izolovaného domova. Test se nepřihlašoval k účtu ani nespouštěl nový turn. Skript `issue-8-app-server/probe.mjs` a schéma v `issue-8-app-server/schemas` jsou v místních podkladech větve. Opakování v PowerShellu z adresáře s podklady:

```powershell
node .\issue-8-app-server\probe.mjs (Get-Command codex.exe).Source
```

| Metoda a parametry | Výsledek na `0.179.0-alpha.5.1` |
| --- | --- |
| `initialize` s `clientInfo: {name, version}`, pak `initialized` | Ověřeno. Před inicializací vrátil server `-32600` a `Not initialized`. Po inicializaci odpověděl s `userAgent`, `codexHome`, `platformFamily` a `platformOs`. |
| `thread/list` s `limit`, `cursor`, `archived` | Ověřeno. Dva aktivní záznamy ve dvou stránkách s limitem 1, konec s `nextCursor: null`. Druhý průchod s `archived: true` vrátil pouze archivovaný záznam. Schéma nabízí mj. `sortKey`, `sortDirection`, `cwd`, `sourceKinds`, `sectionId` a `currentAccountOnly`. Tyto filtry se prakticky netestovaly. |
| `thread/read` s `threadId` | Ověřeno. Aktivní i archivované ID šlo přečíst se stavem `notLoaded`. U aktivního záznamu ID souhlasilo s inventářem a odpověď obsahovala `createdAt` a `updatedAt` jako celé sekundy Unix času. Výchozí `turns` bylo prázdné. Neznámé syntetické ID vyvolalo chybu. Volitelné `includeTurns` je ve schématu, samostatně se nezkoušelo. |
| `thread/turns/list` s `threadId`, `limit: 1`, `itemsView: "full"`, `cursor` | Ověřeno. Dvě kola po jedné stránce, od novějšího ke staršímu, konec s `nextCursor: null`. Obsah zahrnoval syntetické uživatelské zprávy a odpovědi. Dokumentace uvádí i `summary` a `notLoaded` pro rozsah položek. |
| `thread/items/list` s `threadId` a `limit: 1` | Ověřeno omezení. Metoda je v dokumentaci i vygenerovaném schématu. Testovaný store nad syntetickými rollouty vrátil `-32601` a `thread/items/list is not supported yet`. Dokumentace uvádí závislost na schopnostech aktivního úložiště. |
| `thread/loaded/list`, `threadSection/list`, `thread/attachment/list` | Ověřeno. Na konci nebyla načtena žádná relace. Seznam sekcí vrátil jednu položku. Seznam připojených zdrojů byl pro fixture prázdný. Dokumentované odkazy na zdroje, např. pull request, neurčují dostupnost binárních příloh konverzace. |
| Vzdálený App Server a úložiště Codex Cloud | Dokumentováno vzdálené připojení ke Codexu a samostatné Cloud relace v CLI. Neověřeny inventář, historie ani pokrytí jejich úložišť. Zkouška stdio se vztahuje pouze k lokálním datům z izolovaného profilu. |

[Čtení a stránkování](https://learn.chatgpt.com/docs/app-server#list-thread-turns) · [Inventář](https://learn.chatgpt.com/docs/app-server#list-threads-with-pagination--filters) · [Konfigurace CODEX_HOME](https://learn.chatgpt.com/docs/config-file/environment-variables)

## Přípustnost a pokrytí webového ChatGPT

Evropské a mimoevropské podmínky pro jednotlivce mezi omezeními uvádějí automatickou nebo programovou extrakci dat či výstupu. OpenAI Services Agreement pro firemní a vývojářské služby omezuje extrakci na způsoby povolené službou v § 3.3. Pro běžnou historii ChatGPT nebyla doložena dokumentovaná exportní cesta přes CLI či App Server ani příslušné oprávnění. Proto zůstává živá zkouška blokována včetně prostého seznamu nebo načtení jednoho existujícího chatu. [Europe Terms of Use](https://openai.com/policies/eu-terms-of-use/) · [Terms of Use](https://openai.com/policies/row-terms-of-use/) · [OpenAI Services Agreement](https://openai.com/policies/services-agreement/)

| Vlastnost webového ChatGPT | Výsledek |
| --- | --- |
| Inventář, úplnost a stránkování | Blokováno. Schéma a vyčerpání kurzorů lokálního Codexu dokládají rozsah zkoušky s fixture. |
| Text existujícího chatu bez nového promptu, obnovení nebo změny | Blokováno. Lokální výsledek `thread/read` a `thread/turns/list` se týká uloženého Codexu. |
| Stabilní ID a spolehlivý čas změny | Neověřeno pro web. ID a čas z lokálního Codexu nedokládají mapování do účtu ChatGPT ani použitelný signál revize. |
| Projekty a vazby včetně nezařazených, archivované chaty | Neověřeno pro web. Sekce a archivované záznamy z testu patří Codexu. |
| Aktivní větev, obrázky, binární přílohy a vazba ke zprávě | Neověřeno pro web. Syntetická zkouška pokryla pouze textová kola Codexu. |

## Důsledky pro Exporter

| Cesta | Zjištění a doporučení |
| --- | --- |
| [#6](chatgpt-auto-archive-research.md), Chromium a stávající MV3 | Syntetický PoC prošel společným archivačním tokem. Doložení přípustnosti živého získávání dat a opakované párování zůstávají překážkami. CLI ani App Server je pro webový ChatGPT neřeší. |
| [#7](chatgpt-desktop-local-research.md), lokální zdroje desktopu | Výsledek #7 nedoložil podporované čtení historie ze synchronizovaného profilu. Spouštěč aplikace a App Server pro Codex tuto exportní cestu neposkytují. |
| [Oficiální ZIP](https://help.openai.com/en/articles/7260999-exporting-your-chatgpt-history-and-data) | Oficiální ruční žádost ve způsobilém účtu přes Nastavení nebo Privacy Portal. Dokumentace uvádí ZIP s historií a konverzacemi v JSON. Po doručení jej lze analyzovat lokálně. Pokrytí konkrétních projektů, archivovaných chatů, aktivní větve a příloh vyžaduje vzorek. U Business, Enterprise a Healthcare není samoobslužný export v nastavení dostupný. |
| Lokální Codex přes App Server | Kandidát pro doplňkový inventář a normalizovaný náhled. Node může spustit samostatný proces, párovat odpovědi podle ID a stránkovat s pevnými filtry. Před použitím ověřit verzi, schéma, schopnosti store a úplnost oproti současnému adaptéru. Neznámá schopnost, chyba nebo opakovaný kurzor znamená dílčí výsledek. `updatedAt` je časový údaj. Opakovaný čas sám o sobě nestačí k přeskočení exportu. |

Pro lokální Codex ponechat autoritativní surová data a stávající čtení v [localSessions.js](../server/localSessions.js) a [codexIndex.js](../server/codexIndex.js). Stránkované položky App Serveru jsou projekcí zdroje. Shoda s původním JSONL, technickými událostmi a dostupnými soubory vyžaduje samostatnou přejímku. Případný zdroj použít přes společný [archivační modul](../server/projectArchive.js) podle [formátu archivu](export-format.md). Zachovat identitu zdroje a konverzace, potvrzené projektové vazby, Unicode, bezpečné cesty, zámky, staging, rollback, SHA-256, původ technických dat a ochranu lepšího dřívějšího snímku i příloh. Chybějící položka v seznamu nesmí smazat archiv. Při neúplné historii nebo chybějících přílohách uvést omezení v metadatech.

**Návrh dalšího průzkumu po schválení.** U způsobilého účtu ručně vyžádat oficiální export, uložit ZIP do soukromých podkladů a porovnat jej offline s předem známým malým vzorkem běžného, projektového a archivovaného chatu včetně větve a souboru. Dva exporty se známou změnou umožní zkoumat stabilitu ID a význam revizních údajů. Ruční součinnost je potřeba až při této etapě, protože žádost a převzetí balíčku vyžadují přístup majitele účtu. Živý CLI test webového chatu má smysl až s doloženým povoleným rozhraním pro tento účel.

## Kontroly repozitáře

`npm test` prošlo s 308 testy ve 25 souborech. `npm run lint` a `npm run build` prošly. Build upozornil na velikost jednoho JavaScriptového balíku. Průzkum přidává pouze tento dokument.
