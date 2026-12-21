# 4A – Technický průzkum automatizované archivace ChatGPT

Playwright umí na Windows spustit stávající MV3 rozšíření v headless Chromiu. Izolovaný PoC uložil tři syntetické chaty přes skutečný worker, offscreen dokument, párovací API a společný archiv. Pro běh bez obsluhy zůstávají dva blokery. Podmínky pro osobní účty zakazují automatizovanou extrakci. Stávající párování je dočasné a po restartu prohlížeče nebo serveru vyžaduje nový souhlas v aplikaci.

## Podmínky a rozsah

Evropské i mimoevropské podmínky pro osobní účty zakazují automatické nebo programové získávání dat či výstupu a obcházení omezení služby. Pro firemní zákazníky platí samostatná smlouva a případné podmínky objednávky. Pro testovaný scénář nemáme doložené oprávnění k živé automatizaci. Všechny výsledky níže pocházejí ze syntetických dat. Oficiální ručně vyžádaný datový export je samostatná cesta pro způsobilé účty. Pokrytí projektů, archivovaných chatů a příloh by bylo třeba ověřit na skutečně dodaném balíčku. [Evropské podmínky](https://openai.com/policies/eu-terms-of-use/) · [Mimoevropské podmínky](https://openai.com/policies/row-terms-of-use/) · [Smlouva pro zákazníky služeb](https://openai.com/policies/services-agreement/) · [Datový export ChatGPT](https://help.openai.com/en/articles/7260999-exporting-your-chatgpt-history-and-data)

PoC vychází z `d4c1c454`. Navazuje na [formát archivu](export-format.md), [průzkum 3A](chatgpt-archive-research.md) a [projektový archiv ChatGPT](chatgpt-project-archive.md). Stejný `server/projectArchive.js` řídí publikaci projektového archivu obou zdrojů. ChatGPT předává ověřený dokument, historii a přílohy přes rozšíření do `chatgptArchiveApi.js`. Server ověřuje původ, párování, posloupnost bloků a kontrolní součet a teprve poté validuje obsah. Node může dál číst lokální Codex nezávisle na dostupnosti Chromia.

## Výsledky POC-01 až POC-10

| Kritérium | Stav izolovaného PoC | Důkaz a hranice výsledku |
|---|---|---|
| POC-01 Chromium a profil | Ověřeno | Existující rozšíření s původním manifestem nastartovalo v persistentním kontextu. V testovací kopii přežila restart ID instalace a syntetická session cookie. Profil a archivační kořen mají samostatné adresáře mimo repozitář. |
| POC-02 MV3 headless | Ověřeno | Windows, Node 26.13.0, Playwright 1.66.1, Chromium 161.0.8219.4. Worker spustil export a během pozastaveného commitu API Chrome potvrdilo existující offscreen dokument. Worker jej po exportu zavřel. Test používá distribuované Chromium v kanálu `chromium`. [Playwright a MV3](https://playwright.dev/docs/chrome-extensions) · [Offscreen API](https://developer.chrome.com/docs/extensions/reference/api/offscreen) |
| POC-03 relace | Ověřeno synteticky | Cookie `Secure`, `HttpOnly` a s expirací zůstala v profilu. Simulované HTTP 401 zastavilo export před čtením historie a uploadem. Přihlášení do fixture obnovilo přístup ve stejném profilu. Skutečná platnost relace, přihlašovací tok, MFA a CAPTCHA nebyly předmětem zkoušky. |
| POC-04 spuštění | Ověřeno z karty rozšíření | Playwright klikl na standardní ovládací prvky `popup.html` načtené jako běžná karta. Jeden chat nevyvolá dialog hromadného exportu. Worker odmítl příkaz z jiné stránky rozšíření. Spuštění bez jakéhokoli kontextu `popup.html` je ve stávající verzi neproveditelné. |
| POC-05 souhlas a párování | Ověřeny ztráta a obnova párování | V základním běhu poskytuje kopie manifestu oprávnění k loopbacku. Kontrola přesného originu, schváleného kořene, jednorázového kódu a odvolání probíhá přes stávající API. Po restartu Chromia chybí klientský klíč. Po restartu Node jej server odmítne i při živém Chromiu. Bezobslužný restart se stávajícím protokolem je neproveditelný. Přejímka skutečného volitelného oprávnění je ruční. [Úložiště Chrome](https://developer.chrome.com/docs/extensions/reference/api/storage) · [Volitelná oprávnění](https://developer.chrome.com/docs/extensions/reference/api/permissions) |
| POC-06 inventář | Ověřeno synteticky. Živý rozsah neověřen. | Dvě stránky fixture poskytly tři ID, projektový chat, výslovně nezařazený chat a archivovanou položku. PoC zastaví smyčku kurzorů a nesoulad počtu položek. Stávající sidebar slouží k dohledání názvu konkrétního projektu. Úplný zdrojový inventář, rozsah archivovaných položek ani stabilita online kurzorů nejsou doložené. |
| POC-07 změny | Ověřen konzervativní postup. Živý signál neověřen. | Simulovaná důvěryhodná revize a shodný stav dovolují přeskočení. Změna projektu vyžaduje export i při stejné revizi. Bez důvěryhodného signálu PoC plánuje nový snímek i při shodě času. Stávající `update_time` slouží jako údaj v metadatech a jedna z ochran před přepsáním silnější kopie. |
| POC-08 tři chaty | Ověřeno | Každý chat se otevřel samostatně. PoC ověřil URL a titul, rozšíření ověřilo konverzaci a živý dokument a middleware potvrdil commit. PoC ověřil ID, Unicode, projektový stav, dvě stránky historie a SHA-256 souborů před otevřením dalšího chatu. Záměrně jiné ID v historii nedošlo k uploadu. |
| POC-09 výpadky | Ověřeno na Windows v uvedených bodech | Dvě odpovědi 503 na začátku uploadu, tři pokusy celkem s prodlevou 750 a 1500 ms. Server ukončený po ověření uploadu před zápisem nechal starý archiv i nedokončený upload. Zámek archivu i exkluzivně otevřený manifest způsobily bezpečné selhání. Po restartu, novém párování a opakování zápisu zůstala stejná identita chatu. Výpadek uprostřed atomických přesunů a restart samotného workeru během commitu PoC nezkoušel. |
| POC-10 varianty | Ověřeno porovnáním | Shodný syntetický průchod prošel s viditelným Chromium pomocí `--headed`. Přímý adaptér je posouzený návrh bez samostatné implementace. |

## Inventář a změny

- Inventář rozlišuje stabilní ID konverzace v účtu či pracovním prostoru, ID projektu a potvrzené členství. Název, pozice v seznamu a cesta v archivu jsou měnitelné. Konflikt identit musí zastavit aktualizaci. Chybějící vazba znamená neznámý projekt. Výslovné nezařazení má vlastní stav.
- Úplnost potřebuje zdroj s doloženým rozsahem pro daný prostor, projekty, nezařazené a podle zvoleného nastavení i archivované položky. Audit běhu musí uchovat zdroj inventáře, zahrnuté skupiny, počet stránek, stav ukončení kurzorů a případné chyby nebo konflikty. Pokud poskytovatel zveřejňuje celkový počet pro stejný konzistentní snímek, porovnat ho s počtem unikátních ID. Shoda počtů ve fixture ověřuje algoritmus, nikoli smluvní garanci zdroje. Přerušený výpis je dílčí, i když některé chaty už lze bezpečně zpracovat. Chybějící konverzace nikdy nespustí smazání uložených dat.
- Pro přeskočení je nutný doložený neměnný revizní identifikátor vázaný na potvrzený commit. Musí pokrýt změny aktivní větve i změny exportovatelné historie. Název, členství, archivovaný stav, dostupnost příloh a kvalitu snímku posuzovat podle vlastních důkazů. Shoda `update_time` sama o sobě nestačí. Při neznámé revizi znovu načíst dostupný snímek a použít existující ochrany archivu. Obsahový otisk může šetřit lokální přepis po načtení, nikoli prokázat absenci změny před načtením.

## Varianty a hranice 4B

| Varianta | Přínos | Náklady a podmínky |
|---|---|---|
| MV3 v persistentním Chromiu | Nejvíc znovupoužitého kódu. Ověření dokumentu, příprava konverzace a příloh, offscreen upload, ochrany klienta a stávající archiv. | Závislost na distribuci Chromia a rozhraních webu. Balík rozšíření podporuje více služeb a má širší trvalá oprávnění. Vestavěný vstup a párování vyžadují souhlas popsaný výše. |
| Přímý adaptér | Pro doložený oficiální zdroj může Node používat stejné archivní moduly a provozní rozhraní s menším povrchem. Import uživatelem vyžádaného balíčku by nepotřeboval přístup k relaci. | Přímé čtení webové relace podléhá stejným podmínkám. Vyžadovalo by znovu prověřit dokument, historii, projekty, přílohy a ochranu přihlašovacích údajů. Pro oficiální balíček je třeba změřit pokrytí a důvěryhodnost metadat a verzovat jeho schéma. |
| Headed Chromium s MV3 | Vhodné pro výslovné udělení oprávnění a ruční obnovu relace u povoleného zdroje. Zachovává transport a archiv. | Vyžaduje interaktivní relaci OS a při běžném provozu má vyšší nároky na obsluhu. Omezení služby, inventáře a párování platí stejně. |

Pro osobní ChatGPT má smysl nejprve prověřit pokrytí oficiálního balíčku. Výběr živého adaptéru a rozsah inventáře patří do přejímky 4A. Pokud později vznikne doložený povolený živý zdroj, znovupoužití MV3 dává smysl po návrhu a schválení explicitní, odvolatelné autorizace přes restart. Návrh musí svázat tento souhlas s konkrétní instalací, účtem a archivním kořenem, chránit tajemství prostředky OS a při změně identity, expiraci či odvolání odmítnout zápis. Automatické vydávání kódů testovacím runnerem simuluje obsluhu na fixture. Produkční protokol takový krok nedostává.

## Návrh společné lokální stránky a API

Stránka má pro každý zdroj zobrazit připravenost, rozsah dostupného inventáře, cíl, poslední výsledek a potřebnou akci uživatele. Codex ověří místní index a kořen archivu. Budoucí ChatGPT adaptér může dát stav `needs_sign_in`, `needs_pairing`, `source_blocked` nebo `ready`. Po spuštění má stránka zobrazit identifikátor běhu, počty objevených a potvrzených konverzací, dílčí výsledek i důvod zastavení bez soukromých identifikátorů v diagnostice.

| Návrh endpointu | Smlouva |
|---|---|
| `GET /api/archive/v1/sources` | Připravenost, povolené operace a rozsah pro každý adaptér. Odpověď neobsahuje klíče, cookies ani odkazy s přístupovým podpisem. |
| `POST /api/archive/v1/runs` | Přijme zdroj, ID dříve schváleného nastavení kořene a zvolený rozsah. Vrátí `202` a ID běhu, při souběhu `409`. Pouze pro připravený zdroj. |
| `GET /api/archive/v1/runs/{id}` | Rozliší zkoumání inventáře, archivaci, dokončení, dílčí dokončení, zastavení kvůli relaci a chybu. Pokrok zápisu se mění až po commitu. |
| `GET /api/archive/v1/runs/{id}/results` | Omezený stránkovaný souhrn potvrzených, přeskočených a chybných položek s relativními cestami a kódy chyb. Nepřístupný cizím originům. |

Řídicí API lokální stránky má ověřovat loopback, přesný host a u operací měnících stav také origin. Oddělený upload z rozšíření nadále přijímá jen přesný povolený origin instalace a platnou autorizaci. Adaptér nabídne kontrolu připravenosti, iterátor inventáře a sekvenční vytvoření snímku nebo potvrzený přenos. U MV3 má kontrola připravenosti ověřit platné párování před čtením historie. Po restartu serveru nynější worker zjistí odmítnutí až při uploadu. Společný zápis zachová stávající formát, zámek, staging, rollback a ochrany příloh a kvality snímku. Redakce se uplatní před předáním a při validaci dat. Po nejasném výsledku commitu běh nejdřív porovná stav archivu se stabilní identitou konverzace. Lokální přechodné chyby mohou dostat omezené opakování. Vypršení relace, neověřený dokument a zámek po přerušeném zápisu mají vlastní stav pro obsluhu.

## Reprodukce na Windows

Z kořene repozitáře v PowerShellu s Node.js 26 a npm:

```powershell
$pocAssets = 'C:\dev\ai-chat-exporter-podklady\auto-archive'
New-Item -ItemType Directory -Force -Path $pocAssets | Out-Null
$env:CHATGPT_POC_OUTPUT = $pocAssets
$env:PLAYWRIGHT_BROWSERS_PATH = Join-Path $pocAssets 'playwright-browsers'
npm.cmd ci --prefix scripts/chatgpt-auto-archive-poc
& .\scripts\chatgpt-auto-archive-poc\node_modules\.bin\playwright.cmd install --no-shell chromium
node scripts/chatgpt-auto-archive-poc/run.js
```

Každý běh vypíše novou složku `exporter-chatgpt-poc-*` se samostatným profilem, kopií rozšíření a testovacím archivem. Bez `CHATGPT_POC_OUTPUT` použije dočasný adresář OS. Browser routuje požadavky na ChatGPT do fixture a zakáže běžné DNS spojení. Middleware přijímá upload jen na vlastním portu `127.0.0.1`. Zbylá složka `.chatgpt-upload-*` v testovacím kořeni patří ke zkoušce násilného ukončení. Repo, produkční logy, běžný profil a produktivní archiv do zkoušky nevstupují.

Pro běh ve viditelném Chromiu použij `--headed`. Pro ruční přejímku volitelného oprávnění spusť skript s `--manual-permission --manual-login`. Při výzvě klikni na **Sign in to fixture**, potvrď volitelné oprávnění k loopbacku a po simulované expiraci znovu klikni na **Sign in to fixture**. Režim používá původní manifest a stále pracuje se syntetickou relací. Pokud omezení desktopu brání otevření Chromia v automatizovaném prostředí, spusť uvedené příkazy z interaktivního PowerShellu v běžném uživatelském účtu Windows. K předání vystačí verze prohlížeče a výsledek konzolových kontrol.

Regresní ověření zahrnuje `npm test` (25 souborů, 308 testů), `npm run lint` a `npm run build`. Build hlásí upozornění na velikost webového balíčku. Testy archivu již pokrývají redakce, opakování přenosu, vazby projektů, obnovení ověřených příloh a ochranu silnějších snímků. Tento PoC přidává praktický průchod MV3 a poruchové scénáře. Ruční dialog volitelného oprávnění a živá služba nejsou součástí doložených výsledků.
