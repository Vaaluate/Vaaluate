# How it all works

## When you press the key

Vaaluate only listens for its keys while you're in the game. When you press the price key, it does the same as you pressing `Ctrl+C` on the item, which is how the game lets you copy one. It does that once.

That gives it the item as text: the name, the base, the mods, their tiers and what they could have rolled. Whatever you'd copied before goes back afterwards.

Then it draws the card on top of the game. If it's a rare, it waits for you to press **Search**, because most rares aren't worth looking up. Anything else gets priced straight away.

## What it searches for

If you searched for every mod on a rare, you'd usually find nothing, because hardly anyone sells one with the same mods. So it picks up to four things that people tend to pay for:

- The damage per second on a weapon, or the armour, evasion or energy shield on armour if there's a high roll behind it.
- The mods people want most on that kind of item, like movement speed on boots or skill levels on a wand.

To pick them, it gives every mod a score. Most of it is how wanted the mod is on that kind of item, and a better tier adds a bit more. Some mods are worth more together, like a high flat armour roll with a high increased armour roll. On rings and amulets it works out who the item is for first, so attack damage counts for nothing on a caster's ring.

If a rare can still be crafted on, the card also shows how many prefixes and suffixes are empty. They're only searched for you when the item already has two good mods, because that's when people pay for the room.

On a waystone, it goes by what the mods add up to: item rarity, pack size, monster rarity and monster effectiveness. The ones it has a lot of are searched, together with its drop chance and how many mods it has.

On a tablet, the mods for its own league mechanic come first, like Hiveblood on a Breach tablet. After those come the ones any tablet can have, like item rarity and monster effectiveness. If it has none that people look for, it's priced as an ordinary tablet of that kind. How many uses it has left always counts.

The scores are our own opinion of what sells, not something measured from prices. Things like light radius and stun never get picked.

It starts from your own rolls. If fewer than three items match, it asks for a bit less, and the card tells you. If more than 500 match, it adds another good mod or two, because the cheapest of 500 doesn't say much about yours.

Uniques are searched by name, with rolls at least as good as yours. If that finds too few, it only looks at your good rolls.

You can change any of it yourself on the card.

## How it gets to a price

It looks at the ten cheapest listings you can buy straight away and turns them all into one currency. Each seller only counts once, even if they've listed five of the same thing.

If one or two are far cheaper than the rest, it skips them, because they're usually bait or a mistake. Then it takes the middle price of the five cheapest that are left.

When there are only a few sellers, or their prices are all over the place, the card says it's a rough guess.

These are the prices people are asking. There's no way to see what an item actually sold for.

## Currency

Currency is different, because GGG publishes what players really paid on the Currency Exchange. It comes out an hour at a time, so the price can be a little behind the game.

If hardly anyone traded something in that hour, it uses poe.ninja's average instead. The 7-day graphs are from poe.ninja too. It only asks the trade site if neither of them knows.

Prices show in whatever most people paid with, so something that's mostly bought with chaos shows in chaos. Anything worth a divine or more shows in divine, and anything too cheap for that shows in exalted.

The game doesn't always say how many you have when it copies a stack, like with some fragments. When it doesn't, you can type the number in on the card.

## Runeshape prices

This is the only part that looks at your screen. When you press its key, it takes one picture of the box you marked and lets Windows read the words in it. The picture isn't saved or sent anywhere.

It matches those words to a list of rewards and prices them like currency, but only ever in exalted or divine, so you can compare them at a glance. Finished skill gems aren't sold on the exchange, so it looks those up on the trade site. That can take a moment, so they fill in one by one, with a "~" in front because they're a rough price.

## Waystones

The waystone check doesn't go online at all. It reads the waystone you're hovering over and compares it with the mods you've marked.

It remembers your marks without the numbers, so if you mark "27% less Cooldown Recovery Rate", it'll catch 30% as well.

## The trade site's limits

The trade site only lets you search so many times in a few minutes, and it says how many with every answer. Vaaluate keeps count and leaves a fifth of that spare, in case you're using the site yourself.

It also limits how big one search can be. If a search is too big, Vaaluate leaves out the mods that matter least, tries again, and tells you which ones it left out.

While you play, it also reads the trade site's own list of mods every six hours at most, so mods from a new patch can be searched without waiting for an update. It only does that once you've stopped searching and there's plenty of the limit left.

If you check the same item again within ten minutes, it uses the first answer. If you've run out of searches, it tells you how long to wait, and it doesn't keep trying in the background.

## Why it's small

The installer is about 6 MB, and about half of that is the setup program itself. Vaaluate is small because the card is drawn with WebView2, which already comes with Windows 11.

WebView2 is also what uses most of the memory. So Vaaluate only starts it when the game or Settings is open, tells it to use less when you haven't checked anything for 30 seconds, and closes it a minute after you quit. Then it's just the icon in the system tray.

## Discord

This is off unless you turn it on.

Discord status follows the game's log to find your class, level and zone, and passes those to Discord on your PC. It ignores your chat, and it never sends any names.

## The code

| Folder | What it does |
|---|---|
| `src/core` | Reads items, picks the search and works out prices |
| `src/app` | The card, the price list, the waystone screen and Settings |
| `src-tauri` | The Windows program: keys, tray, overlay and updates |
| `src/data` | Items, mods, tiers and runes, made by the `build-` scripts in `scripts` |

## Building and testing

The tests need Node 22 and nothing else:

    npm test
    npm run check -- test/items/NewExplicitTypeDefinitions.txt --dry

The second one shows what it would search for, without sending anything.

To build the installer on Linux, you need Rust with the `x86_64-pc-windows-gnu` target, mingw-w64, Python 3 and zip. The setup program also needs Wine with [Inno Setup](https://jrsoftware.org/isinfo.php) 7.1.1 in it. Without `ISCC` you get only the zip:

    ISCC='C:\Inno Setup\ISCC.exe' sh scripts/build-windows.sh OUT_FOLDER

`Vaaluate.exe --demo` shows the card with made-up prices, without the game.
