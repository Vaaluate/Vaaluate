<p align="center"><img src="docs/pictures/banner.webp" alt="Vaaluate"></p>

<p align="center"><a href="https://github.com/Vaaluate/Vaaluate/releases/latest"><img src="docs/pictures/badges/version.svg" alt="Version"></a> <img src="docs/pictures/badges/windows.svg" alt="Windows 10 and 11"> <a href="LICENSE"><img src="docs/pictures/badges/licence.svg" alt="MIT licence"></a></p>

<p align="center"><b>An ultra-lightweight price checker for Path of Exile 2.</b></p>

<p align="center"><img src="docs/pictures/price-check.png" width="420" alt="A price check of a pair of gloves: the item's lines with the searched ones highlighted, its top rolls marked, and a price of 10 divine underneath"></p>

Hover over an item and press your keybind. Vaaluate looks it up on the trade site and shows you a price in game. [Here's how it all works](docs/HOW_IT_WORKS.md).

> Early version, still being worked on.

## Install

<p align="center"><a href="https://github.com/Vaaluate/Vaaluate/releases/latest/download/Vaaluate-Setup.exe"><img src="docs/pictures/download.png" width="300" alt="Download for Windows"></a></p>

1. Download and run the [installer](https://github.com/Vaaluate/Vaaluate/releases/latest).
2. If Windows warns you, click **More info**, then **Run anyway**. The app isn't signed yet.
3. Start the game and check an item.

Needs 64-bit Windows 10 or 11, and the game in English, in windowed or borderless mode.

## Features

- **Price check:** a price for any item, with the ten cheapest listings and a click to change what it searches for.
- **Mod scores:** each mod's tier, and how much buyers want it.
- **Currency prices:** a list of what everything's worth on the Currency Exchange, with 7-day trends and favourites.
- **Runeshape prices:** what each Expedition reward is worth, right beside it.
- **Waystone check:** warns you about the mods that are dangerous for your build.
- **Discord status:** shows your class, level and zone, if you turn it on.

The default keybind is `Ctrl+D`. To change it, or your league and card size, right-click the Vaaluate icon in the system tray and choose **Settings**.

## Runeshape prices

Open the Runeshape Combinations window and press `Ctrl+Shift+D`. The first time, drag a box around the window. After that, prices show beside each reward.

<p align="center"><img src="docs/pictures/runeshape.png" width="420" alt="The Runeshape Combinations window with a price in exalted beside each of its seven rewards, the dearest in red"></p>

## Waystone check

Hover over a waystone and press `Ctrl+Shift+W`. Click any mod that's dangerous for your build, and it shows in red at the top from then on.

<p align="center"><img src="docs/pictures/waystone.png" width="420" alt="The waystone screen: 2 dangerous mods in red at the top, then the other mods, then pack size, waystone drop chance, revives, monster rarity and monster effectiveness"></p>

## Is it safe to use?

- Never asks for your password, and has no tracking.
- Never changes the game or reads its memory.
- Only looks at your screen when you press the Runeshape key, and only inside the box you marked.
- Discord status is off by default. It only shows your class, level and zone, which it gets from the game's log, never your chat.
- Abides by all of the trade site's request limits.

## Feedback

Send feedback [here](https://github.com/Vaaluate/Vaaluate/issues/new?template=feedback.yml) or in Settings. If a price looks wrong, include the item's text: hover over it in game and press `Ctrl+C`.

## Licence

Free and open source under the [MIT licence](LICENSE). Credits are in [THIRD_PARTY_NOTICES.txt](docs/THIRD_PARTY_NOTICES.txt). Item pictures belong to Grinding Gear Games.

This product isn't affiliated with or endorsed by Grinding Gear Games in any way.
