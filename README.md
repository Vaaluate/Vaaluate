<p align="center"><img src="docs/pictures/banner.webp" alt="Vaaluate"></p>

<p align="center"><a href="https://github.com/Vaaluate/Vaaluate/releases/latest"><img src="docs/pictures/badges/version.svg" alt="Version"></a> <img src="docs/pictures/badges/windows.svg" alt="Windows 10 and 11"> <a href="LICENSE"><img src="docs/pictures/badges/licence.svg" alt="MIT licence"></a></p>

<p align="center"><b>An ultra-lightweight price checker for Path of Exile 2.</b></p>

<p align="center"><img src="docs/pictures/price-check.png" width="420" alt="A price check of a pair of gloves: the item's lines with the searched ones highlighted, its top rolls marked, and a price of 10 divine underneath"></p>

Hover over an item and press your keybind. Vaaluate looks it up on the trade site and shows you a price in game.

> Early version, still being worked on.

## Install

<p align="center"><a href="https://github.com/Vaaluate/Vaaluate/releases/latest/download/Vaaluate-Setup.exe"><img src="docs/pictures/download.png" width="300" alt="Download for Windows"></a></p>

1. Download and run the [installer](https://github.com/Vaaluate/Vaaluate/releases/latest).
2. If Windows warns you, click **More info**, then **Run anyway**. The app isn't signed yet.
3. Start the game and check an item.

Needs 64-bit Windows 10 or 11, and the game in English, in windowed or borderless mode.

## How it works

- Vaaluate searches the trade site for the item's best mods, at the same rolls or better, and prices it from the five cheapest listings.
- Currency works differently: its prices come from the game's own Currency Exchange.

## Features

- **Rares:** see the mods and tiers first, then press **Search** if it looks worth it.
- **Change the search:** click a mod to add or remove it, or type your own numbers.
- **Search types:** Quick Price for the best mods, Exact for the same base and every mod, Broad for slightly lower rolls.
- **Listings:** see the ten cheapest and compare them with your item.
- **Currency prices:** a list beside the card, with 7-day trends and favourites.
- **Mod tiers:** shown next to each mod, with tier 1 highlighted.
- **Waystones:** see the mods you've marked as dangerous first, in red.
- **Runeshape prices:** see what each Expedition reward is worth.

## Settings

Right-click the Vaaluate icon in the system tray and choose **Settings** to change your keybinds, league, card size and more. The default keybind is `Ctrl+D`.

## Runeshape prices

Open the Runeshape Combinations window and press `Ctrl+Shift+D`. The first time, drag a box around the window. After that, prices show beside each reward.

<p align="center"><img src="docs/pictures/runeshape.png" width="420" alt="The Runeshape Combinations window with a price in exalted beside each of its seven rewards, the dearest in red"></p>

## Waystone check

Hover over a waystone and press `Ctrl+Shift+W`. Click any mod that's dangerous for your build, and it shows in red at the top of every waystone you check from then on.

<p align="center"><img src="docs/pictures/waystone.png" width="420" alt="The waystone screen: 2 dangerous mods in red at the top, then the other mods, then pack size, waystone drop chance, revives, monster rarity and monster effectiveness"></p>

## Is it safe to use?

- Never asks for your password, and has no tracking.
- Never changes the game or reads its memory.
- Only looks at your screen when you press the Runeshape key, and only inside the box you marked.
- Discord status is off by default. It only shows your class, level and zone, which it gets from the game's log. It ignores your chat.
- Abides by all of the trade site's request limits.

## Feedback

Send feedback [here](https://github.com/Vaaluate/Vaaluate/issues/new?template=feedback.yml) or in Settings. If a price looks wrong, include the item's text: hover over it in game and press `Ctrl+C`.

[Here's how it all works](docs/HOW_IT_WORKS.md).

## Licence

Free and open source under the [MIT licence](LICENSE). Credits are in [THIRD_PARTY_NOTICES.txt](docs/THIRD_PARTY_NOTICES.txt). Item pictures belong to Grinding Gear Games.

This product isn't affiliated with or endorsed by Grinding Gear Games in any way.
