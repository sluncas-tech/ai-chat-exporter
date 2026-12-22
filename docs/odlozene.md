# Odložené

Náměty pro pozdější vývoj. Nejde o schválené zadání k implementaci.

## 1. Kontrola integrity archivu

- Samostatná kontrola archivu ChatGPT i Codex, spustitelná z lokální exportní stránky.
- Ověřit strukturu adresářů, manifesty, metadata, existenci souborů, velikosti, SHA-256, relativní odkazy a duplicity stabilních ID.
- Hlásit chybějící, poškozené a neočekávané soubory.
- Kontrola pouze pro čtení; žádné automatické opravy ani mazání.

## 2. Diagnostika zamčených souborů ve Windows

- Při selhání aktualizace archivu kvůli zamčenému souboru či adresáři zjistit, pokud možno, proces, PID a cestu.
- Prověřit možnosti diagnostiky ve Windows, případně pomocným nástrojem v C#.
- Zvážit omezené opakování operace při dočasném zámku, srozumitelný záznam chyby a možnost pozdějšího opakování exportu.
- Zachovat původní ověřený archiv; neukončovat cizí procesy automaticky.

## 3. Převod interaktivních prvků ChatGPT do standardního Markdownu

- Prověřit reprezentaci interaktivních a deklarativních prvků odpovědí v exportovaných datech.
- Navrhnout čitelnou statickou reprezentaci pro běžné Markdown prohlížeče a lokální fulltextové vyhledávání.
- Zachovat dostupná významová data a původní archivní zdroj; nezaměňovat statickou reprezentaci za funkční interaktivní prvek.

Každé téma před zahájením implementace samostatně upřesnit a zadat jako issue.
