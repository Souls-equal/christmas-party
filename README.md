# Christmas Party

Christmas Party is a Bloxd.io World Code project with a shared spawn, NPC
mini-game selection, Hide & Seek, Snowball Fight, Ice Floor, Gift Rain, Gift
Factory, Snow Race, and a leaderboard that travels between lobbies with the
players.

## How it works

Players enter the `default` variation at `[56.5, 140, 82.5]` and click an NPC
to join its mini-game variation. Each player has one personal score. Each
lobby keeps its own top 20, and each player carries a copy of the best top 20
it has encountered. When a player joins a lobby or changes score, those lists
and the player's own score are merged and saved to both databases. Players
sync before changing variations, spreading the leaderboard without a central
server. The merged top is displayed on every arrival, with no placeholder
players. Only positive scores appear in the leaderboard or its lobby and
carried snapshots; a player can still view their own zero score with `/cp score`.
Legacy zero-score entries are removed on the next synchronization. When an
online player's score is known to be zero, stale positive entries for that
player are also removed on synchronization. The virus shares historical
snapshots, so a stale positive score belonging to an offline player can still
reappear until that player's score is observed in a lobby; the API does not
provide a global way to verify or erase every offline copy.

| Data | Database | Key |
| --- | --- | --- |
| Personal score | Player | `cp.score` |
| Carried top 20 | Player | `cp.top` |
| Local top 20 | Lobby | `cp.top20` |
| Unpaid round points | Lobby | `cp.pendingScores` |
| Achievements (wins by game and best score) | Player | `cp.achievements` |
| Unpaid wins | Lobby | `cp.pendingWins` |

## Achievements shop

Both world versions add an **Achievements** category to the shop. It contains
30 informational, non-purchasable tiles: three tiers each for total wins,
wins in each of the eight mini-games, and score. Tiles use themed item or block
images (such as Snowball, Ice, presents, Updraft, Snowdash, White Kart and Book).
If the engine rejects an image, that tile falls back to Book. Present images
are used by the games but are absent from the currently published item/block
catalogues, so their appearance requires in-game verification. Titles use
bronze, silver and gold for the tiers; progress and status use contrasting
colors, with green for completed challenges. There are no rewards yet. The second target is the first squared, and the third is the second squared:

| Challenge | Tier 1 | Tier 2 | Tier 3 |
| --- | ---: | ---: | ---: |
| Wins in total | 5 | 25 | 625 |
| Wins in each mode | 3 | 9 | 81 |
| Score | 10 | 100 | 10,000 |

Only a **sole first-place finisher in the round ranking** gets one win; tied
first places do not count. Hide & Seek uses its existing individual survival
ranking, including when the Seeker team wins. A canceled Snow Race has no
winner. A player's existing score is used immediately; the highest score reached
is retained, so an achieved score tier stays completed. Previous wins were not
recorded, so victory counters start at zero when this feature is installed.

Achievement data is stored per player and follows them between variations of
the same world. The two separate worlds do not share progression. If a win
cannot be saved to the player, it is queued in the current lobby and retried
while online or when the player rejoins that **same lobby**. If both databases
fail, it is held in memory while the lobby remains running. A crash, persistent
database failures, or failure between clearing a queue and saving the player
can still lose progress; the APIs do not provide an atomic transaction. Shop
appearance, individual overrides and database behaviour need verification in
Bloxd.

## Quick Play matchmaking

Each mini-game lobby accepts up to 18 players via Quick Play while waiting,
with an absolute limit of 20. Once a round begins, its Quick Play limit tracks
the current lobby population, including spectators, to avoid routing more
players there; the waiting limit is restored at the end. A departure lowers
the limit too, so it does not intentionally create a new Quick Play slot.
Players can still join an ongoing round by lobby name or through a friend, up
to the absolute limit, following that mini-game's existing late-join rules.
The spawn lobby is not changed. Bloxd says matchmaking updates take time to
propagate and lowering a limit never removes existing players, so this is not
an instantaneous or strict entry barrier. Verify matchmaking in-game.

## Round scores in name tags

During Gift Rain and Gift Factory rounds, each participant's name tag shows
their current gift or factory points to other players, including late spectators.
These are round scores, not the persistent global score. The existing subtitle
and name-tag styling are preserved and restored after the round or departure.
The other modes rank by survival, finish or role rather than a comparable round
score; Parkour's platform points are global bonuses rather than its ranking.
Actual name-tag rendering and visibility require in-game verification.

## Chat prefixes

Both worlds recompose and broadcast chat with `[OWNER]` for `K4miNoK4mi` and
`[DEV]` for `EPICOO00000`, then suppress the native copy. As in Dungeon Break,
these broadcasts reach everyone regardless of the original channel. Other
players use normal chat. Gift Factory commands remain private and are handled
before broadcasting. The in-game rendering and chat behaviour still need
verification in Bloxd.

## Lobby podium

The lobby displays statues for its three highest known positive scores: gold
at `[47, 142, 82]`, silver at `[49, 141, 82]`, and bronze at `[45, 140, 82]`.
Their name tags show rank, name, and points; missing places stay empty. The
ranking is the lobby's virus-synchronized top, not a central global database,
so offline players can appear and different lobbies may temporarily disagree.
Ties follow the leaderboard's alphabetical order. Online players' equipped
cosmetics are used when available; offline or unavailable cosmetics use the
Person mesh defaults and are not stored. The podium refreshes on arrival and
approximately every five seconds, and retries failed operations when possible.

Rendering, nametags, default appearance, position and reload recovery depend
on the Bloxd engine and should be verified in-game. A World Code reload after
an unsuccessful initial positioning may leave an unlocated mesh at the engine's
creation position if cleanup also fails; the podium never deletes unrelated
entities by scanning arbitrary locations.

## Music

The lobby uses `TownTheme`; Hide & Seek uses `snowflake-Ethereal-Space`,
Ice Floor (Spleef) uses `LonePeakMusic-Highway-1`, Snowball Fight uses
`Tower of Doom`, Christmas Parkour uses `happy`, Gift Factory uses
`Heroic-Demise-New`, Gift Rain uses `Awkward Comedy Quirky`, and Snow Race uses
`Epic2`. Christmas Parkour uses this track in its variation.
As in Dungeon Break, the `music` client option is checked every five seconds.
Unlike that check alone, this implementation also stops and restarts each
player's song after its documented duration (97, 76, 147, 153, 181, 302, 29
and 143 seconds respectively), on separate ticks, to request a loop. The durations
in the official catalogue are rounded; exact timing, audible gaps and playback
still need verification in Bloxd. On arrival in an unconfigured variation, a
managed track is reset to that variation's default while unrelated music is
left alone. The test harness cannot play audio.

## Round scoring

Each round ranks the players present at its start. For N players, first place
receives N × 10 points, second (N − 1) × 10, down to 10 for last place. A tie
shares the points for its occupied places equally: for example, a tie for
second and third in a three-player round earns 15 points each. Late joiners
are not ranked. Rankings and points are shown in English at the end; points
are credited to the existing global score and top 20 as soon as the place is
fixed. Leaving while still competing counts as an elimination, and reconnecting
does not earn a second award.

In Ice Floor, Snowball Fight and Christmas Parkour, later elimination means a higher place. In Gift
Rain, gift scores rank the remaining players, with ties shared; leaving early
counts as an elimination. Each player's net gift score (after crush penalties)
is credited separately in addition to placement points, at round end or on
departure. In Snow Race, racers are ranked by finish time, with simultaneous
finishes tied. Those who have not finished within 60 seconds of the first
finisher share the remaining places; leaving mid-race counts as an elimination.
In Hide & Seek, the original Seeker is last; Hiders are ranked by survival time,
including a Hider who is converted to Seeker after a departure. Uncaught Hiders
share the top places. This survival ranking also applies when the Seeker team wins.
Each Seeker who actually finds a Hider receives 10 bonus points immediately, in
addition to placement points; this includes converted Hiders and late Seekers.
Only the finder earns the bonus. Automatic proximity, contact and clicks count,
but departures and automatic Seeker replacement do not. Capture bonuses do not
change the survival ranking; ranked players' bonuses are shown separately in the
round results. Late Seekers can earn bonuses but are not added to the ranking.
If a player leaves before the round ends, their placement points are written during the
leave callback. Bloxd does not document whether player database access remains
available at that instant: if it fails, the points are queued in that lobby and
retried when the player next joins **that same lobby**. They cannot be claimed
from a different lobby, so this is not a guaranteed cross-lobby offline payout.
Database and disconnect behaviour must be verified in Bloxd; a lobby failure
between clearing a pending credit and writing it also cannot be made atomic with
these APIs.

## Choosing a world version

These are **two separate Bloxd worlds** with the same hub and NPC locations.
Use the bundle matching the world into which it is pasted:

| World | Sources | Generated World Code |
| --- | --- | --- |
| Original map | `src/` | `world-code/worldCode.js` |
| New map | `src-v2/` | `world-code/worldCode-v2.js` |

The source trees are independent: a later gameplay change must be applied to
both trees if it is intended for both worlds. The mini-game descriptions below
use the **new map coordinates**. The original version retains its earlier map positions; shared fixes, such as
Snowball Fight chunk loading, apply to both versions:

| Mini-game | Original map | New map |
| --- | --- | --- |
| Present Panic spawn | `[2026.5,1001,-1978.5]` | `[474.5,1,21.5]` |
| Gift Factory first conveyor end | `[-1979,1005,-1959]` | `[21,4,41]` |
| Ice Floor waiting / first floor | `[1088,1223,-920]` / `[1088,1218,-920]` | `[192,73,72]` / `[192,67,72]` |
| Christmas Parkour spawn / first platform | `[2075.5,1002,2072.5]` / `[2095,1001,2076]` | `[-972,1010,1042]` / `[-947,1009,1040]` |
| Gift Rain centre | `[1043.5,1037,2037.5]` | `[544,2,36]` |
| Snowball Fight spawn / centre | fixed `[-878,1052,1057]` | centre `[340,27,98]`, random radius 50 |
| Hide & Seek spawn | `[1130,1028,1097]` | `[1122.5,1003,1120.5]` |

Snow Race remains at the same location in both versions.
The two World Codes do not themselves transfer scores or player data between
separate worlds.

## Mini-games

| NPC / mini-game | Variation | Status |
| --- | --- | --- |
| Snowball Fight | `snowball_fight` | Playable |
| Christmas Parkour | `christmas_parkour` | Prototype; in-game verification pending |
| Ice Floor | `ice_floor` | Playable |
| Gift Rain | `gift_rain` | Playable |
| Gift Factory | `gift_factory` | Conveyor factory; in-game verification pending |
| Present Panic | `present_panic` | Prototype; in-game verification pending |
| Snow Race | `snow_race` | Playable |
| Hide & Seek | `hide_seek` | Playable |

NPCs are restored after reload and creation is retried when a chunk loads or a
spawn fails. Their labels describe the implemented games. Their head and body are aligned and their
rotation is periodically reapplied toward the spawn while the held disabled AI
keeps them still. The heading convention and visual result need in-game validation.
Snow Race's NPC name is blue and Present Panic's is red.
NPC locations and variation names live
in `src/config.js` and `src-v2/config.js`. Gift Factory uses the supplied map coordinates. Present Panic uses its supplied NPC and arena spawn positions.
`/cp spawn` returns players to the hub. Buying a shop item with the key
`lobbySpawn` also returns the buyer to the spawn: from other variations it
syncs the leaderboard and requests `default`; in `default` it teleports them
directly to the spawn point. The item must be configured in the shop separately.

### Christmas Parkour

Players arrive at `[-972, 1010, 1042]`. With two players a 30-second
countdown begins; everyone is returned to spawn with an empty inventory when
the round starts. Late arrivals spectate until the next round. A player falling
five blocks below the last platform they stood on (or the starting level) is
eliminated and returned to spawn as a spectator. Once the first generated
platform has disappeared for the first time, players still on the spawn side
of its X coordinate are also eliminated; that side stays out of bounds for the
rest of the round, even if the platform reappears. The first platform is only
generated when an active player approaches, and failed cleanup is retried before
the restriction takes effect. Simultaneous eliminations tie;
leaving counts as elimination. The round ends when at most one player remains,
with the standard placement points awarded to the last survivor. A fall during
waiting only returns the player to spawn. There is no finish line or time limit.

The shared path begins at `[-947, 1009, 1040]` and proceeds toward X+, with
platforms from 1×1×2 to 3×1×3, varying in Z and by up to one Y level between
successive platforms. The first stays for 15 seconds after creation, with each
successive platform lasting 0.5 seconds less, down to a minimum of 3.5 seconds.
A private direction arrow for every player, including spectators, points to the
furthest intact, currently generated platform and disappears when none exists.
Platforms may reappear after a one-second gap if a player is nearby. Each player earns one bonus point for each distinct generated platform
they stand on during a round, even if it reappears; revisits give no extra
points. This bonus is in addition to placement points. Failed bonus credits are
retried during the lobby session; if both player and lobby storage remain
unavailable when a player leaves, those credits cannot be guaranteed.

Generation uses only empty, loaded space and does not replace existing blocks.
Failed or unloaded cleanup is retried while the lobby runs. Cleanup at lobby
close is best-effort; platform ownership is kept in memory, so an abrupt
shutdown or reload can leave blocks behind. The starting approach, jump
reachability, spectator mode, chunk loading and timing need verification in
Bloxd.

### Ice Floor

At the start of each round, players are scattered on random distinct tiles,
away from the edge and preferably at least three blocks apart.

The arena is centred at `[192, 67, 72]`, with four horizontal Ice disks
of radius 25.5 at Y 67, 47, 27 and 7. Each disk uses block-centre
distance and overwrites existing blocks within it. The disks are rebuilt in
bounded tick batches before each round; all arena chunks must load first.
Two players start a 30-second countdown, and play starts when rebuilding is
complete. Waiting players start on the existing invisible block at `[192, 73, 72]`
and can drop onto the main ice floor; they return to the waiting point only
when falling more than 10 blocks below it (below Y 63). Spectators can fly. Active players start at Y 68, above the top ice layer (Y 67). When an active player
stands on Ice, it turns into Ice Bricks, then Ice Bricks Slab and finally Air.
Each transition starts at 0.75 seconds and accelerates linearly over the first
120 seconds of the round, down to a minimum of 0.25 seconds per transition.
A tile keeps the interval it had when first stepped on; each visible stage lasts
at least that interval even if a tick or chunk load is delayed. Active players
use `survivaladventure` and receive a Frosty Push Stick: click a nearby active
player to push them without damage. Spectators return to `survivaladventure`
when the round ends. The stick has a 0.6-second cooldown and works only during a round;
spectators and waiting players cannot push or be pushed. All PvP damage in this
variation returns zero. Falling below Y 2 eliminates a player;
the last survivor wins. Late joiners spectate until the next round.
The platform, chunk loading, teleport collision, stick targeting and push strength,
zero-damage PvP behaviour and ice timing must be checked in Bloxd.

### Snowball Fight

Spawn centre: `[340, 27, 98]`. On arrival, round start and respawn,
a random horizontal position within 50 blocks is chosen. The search starts at
Y 27 and rises one block at a time until both feet and head are in loaded Air.
On entry, both world versions request their potential spawn chunks using
`api.getBlock` and wait at least one tick before placing players there. The new
world requests the chunks covering the spawn disk and vertical search range;
the original world requests its fixed spawn chunk. If a chunk is still
unavailable, a teleport or respawn fails, or no safe position is found in the
new world, the placement is retried; a round cannot start until all players
have been placed. Chunk loading and terrain must still be verified in Bloxd.
Players use `survivaladventure` and receive one
Snowball Launcher. Snowball projectile damage is multiplied by 15 (five times
its previous value), and natural health regeneration is disabled while in this
variation. Health is restored at the start of each round and on respawn; the
previous regeneration setting is restored on departure. When at least two players are
present, the round starts after 30 seconds. Players have three lives; a death
from a snowball costs one life. Other deaths do not cost a life. Players
respawn automatically; after the third snowball death they enter free spectator
mode. Late arrivals spectate until the next round. The last remaining player wins, and
lives and equipment reset when the next round starts.

### Gift Rain

The existing circular arena is centred at `[544, 2, 36]`, radius 18;
no terrain is built or destroyed. Two players start a 30-second countdown and
a round lasts three minutes, or ends early if at most one active player remains
after a departure. Late arrivals spectate until the next round.

Native `Yellow Present`, `Red Present`, `Blue Present`, and `Green Present`
BloxdBlock meshes fall in waves, with fractional sizes and cubic, tall, or
elongated proportions.
Small gifts are worth one point and giant gifts 3–6 points. A red glass marker
warns where each giant gift will land. Giants fall faster and squash players
they hit, subtracting up to three gift points (never below zero). They apply Slowness for four seconds;
players cannot collect gifts during that time, and another hit restarts it.
Readable mesh scale settings are restored afterwards.
Gifts can be collected after landing, only by active players whose native
gamemode is not spectator; unknown gamemode reads block pickup. They expire
after a progressively shorter period. Waves intensify, eventually targeting
active players. Gift columns are chosen so their footprints fit inside the disk; missing or unloaded ground is
skipped. The game limits active gifts to 14 (at most 28 meshes including
warnings), and retries failed mesh deletions. The names of these newly added gift
blocks were supplied by the owner and are not yet in the available official block
catalogue; their validity and proportions must be checked in game. To address
floating models, their visual position is lowered by half their Y size while
the collection and crushing bounds stay at the logical floor height. This
scale-dependent pivot correction is an estimate and must be checked in game.
The largest gifts are scaled down without changing their point values. No gifts spawn until a round starts.

### Present Panic

With at least two players, a 30-second countdown starts the round; players
spawn at `[474.5,1,21.5]` and have 10 seconds to move before the first
explosive present is assigned randomly. The holder passes it by striking another active
player in melee; all player hits deal zero damage. The 20-second fuse does not
reset on a pass, and a short 0.75-second cooldown prevents immediate tag-back.
At the deadline the holder is eliminated, becomes a spectator, and a new gift
with a fresh fuse is assigned among survivors; the last player wins. Late arrivals
spectate. During the pre-round wait, falling to Y -4 or lower (five blocks
below spawn) returns the player to spawn without elimination or points. During
an active round, including the opening movement period, the same fall threshold
immediately eliminates the player; they
are returned to the spawn as a spectator. Simultaneous falls tie. If the holder
falls, another survivor receives a fresh gift and fuse. Departures also count as
eliminations and the remaining players continue.
Active players see a private arrow towards the holder; the holder instead sees
an arrow to the nearest other active player, updated every 250 ms as they move.
Spectators do not see or become targets of these arrows. The gift is forced
into the holder's selected hotbar slot. Its carrier receives
level 1 `Speed` for the remaining fuse, which transfers with the gift; an
existing Speed effect is not overwritten or removed. Small sparks appear
while carried. A fuse explosion emits a larger yellow, orange, red and black
particle burst; the game does not alter terrain. If the runtime rejects a
custom particle system, the error is logged once and documented firecracker
presets are used instead (preset sizes cannot be customized); custom systems
are retried after 30 seconds.

The NPC is at `[56.5,140,65.5]`; no arena boundary is enforced. The game uses `survivaladventure`;
the real held item `Red Present`, melee callbacks, particle appearance, spectator
mode, and alignment still need in-game testing. `Red Present` is used by the
other games' native gift meshes but is not listed in the official item list.

### Gift Factory

Two players start a 30-second countdown, followed by a five-minute round.
Players are assigned in turn to the four supplied arrival, start and spectator
positions: `[33,4,19]`, `[11,4,23]`,
`[45,4,41]`, `[33,4,52]`. With more than four players the
positions repeat. Late arrivals spectate; there is no factory boundary.

Each player has one independent random order at a time, requiring exactly one
box, one ribbon and one toy. Filling it immediately replaces it. The sidebar
shows the order's themed names in matching colors alongside the actual Bloxd
block icons; the collected items use the same themed display names. Click a
material block anywhere in the variation to receive that item (maximum three
of each in inventory); the names are:

- Box: Green, Red, Yellow or Blue Planks.
- Ribbon: Green, Red, Yellow or Blue Carpet.
- Toy: Pink, Red, Yellow, Blue or Green Ceramic; Block of Moonstone, Block of Gold,
  Block of Diamond, Ancient Maple Log, Bowling Alley Floor, Crystal Block, or Ice Bricks. The supplied
  “Cristal Block” is named `Crystal Block` in the official block list.

The first conveyor ends at `[21,4,41]`. Holding a material, click any block on the first conveyor's path at Y 4.
It is removed from the hand and appears as its own moving mesh at the clicked
block, following the rest of the path toward the machine. One material from
each category is accepted per batch. After the last material reaches the
machine, processing takes four seconds; a Present mesh
then travels along the second conveyor. Its color follows the box material;
the native model's ribbon color is not customized to match the order. A new
batch can start after the previous gift leaves the machine. Each player can
have up to 12 finished or travelling gifts awaiting delivery.

Both paths travel at four blocks per second (up to 12.25 seconds for materials,
depending on where each is deposited, and 11.5 seconds for gifts). Material
mesh coordinates are offset by `[+0.5, +0.5, +0.5]` from the path;
finished Present meshes use `[+0.5, +0.225, +0.5]`, 0.275 blocks lower. The
clicked block coordinates are unchanged. After the last material reaches the
machine, the gift takes at least 15.5 seconds to reach delivery. Players and meshes
share the visible paths, so meshes may overlap; batches and delivery queues
remain independent.
When a gift reaches the end, its mesh disappears and it enters its owner's
queue. Click any Green, Red, Yellow or Blue Present block in the inclusive area
`[35,4,11]`–`[46,12,20]` to submit the owner's oldest ready
gift, regardless of the clicked Present's color. Private source arrows point to
the exact missing materials of the current order: Blue Planks at
`[23,5,55]`, Yellow at `[21,5,55]`, Red at
`[18,5,55]`, Green at `[15,5,55]`, all Carpets at
`[37,5,46]`, and each toy at
its own configured station in `src-v2/game/giftFactory.js`. They disappear when
the matching material is held or deposited, or when a matching gift is already
in transit or ready; they update as inventory and orders change. A direction arrow points to
the start of the first conveyor when all three material categories are in hand
or already deposited; it disappears once all have been sent. A separate arrow
points just past the second conveyor's exit when a gift is ready, until the
player submits it. The arrows are private to each player. Correct recipes earn three
factory points; incorrect ones cost one, floored at zero. Rankings use factory
points at the deadline; ties share placement awards, departures count as an
elimination, and the round ends early with at most one player remaining.

The new-map conveyor coordinates are in `src-v2/game/giftFactory.js`; there are no terrain
writes. All matching material blocks elsewhere in this variation are also
interactive, even decorations. `!orders`, `!box`, `!points`, `!bin`, `!reset`
and `!factory` are factory-only commands. `!bin` discards the held material
stack; `!reset` clears that player's inventory, in-flight work, orders and
factory score. The inventory is cleared at round start/end and dropping is
blocked. In-progress work is lost on disconnect or reload; unpaid scores may be
queued only in the same lobby, not durably.

Verify the block names, exact click coordinates, item availability, mesh model
pivots/heights, visually overlapping multiplayer paths, timing, spectator mode
and delivery in Bloxd. In particular the four Present names are supplied by the
owner but are not in the official block list. The mesh offset follows the
owner's in-game feedback; visual alignment still needs to be rechecked in Bloxd.

### Snow Race

The hub host is at `[60.5, 140, 65.5]`; arrivals wait at
`[-769.5, 1059, -916.5]`. With at least two players, the countdown is 30 seconds.
At the start, each racer is moved to `[-787.5, 1059, -894.5]`, seated in their
own White Kart, and faces `[0, -0.2, 1]`. All karts currently start at the same
point as requested; test collisions and spacing on the actual track. If a kart
cannot be created or mounted, all partial karts are cleaned up and the start is
retried. A lost kart is recreated, and racers who dismount are remounted.

Each race uses a freshly generated, smoothly curved loop, generally about
230–320 by 165–250 blocks horizontally, extending east or west of the start. The
road is made from White Chalk with Block of Coal markings; alternating Orange
Wool and White Wool mark its edges. A 17×17 waiting platform is generated at
the arrival point. The generated surface is at Y 1058 and replaces blocks on
its footprint; the area is expected to be empty. Generation and cleanup are
batched. The full new circuit and launch area must be built before karts spawn;
unloaded chunks are requested with `getBlock` and retried on later ticks. If a
chunk or write remains unavailable, the countdown waits instead of starting a
race on an incomplete route. Chunk loading and the smoothness of turns must be
checked in Bloxd.

At race end the old route is removed, with failed and unloaded chunks retried.
Its layout seeds are stored in the lobby database before construction so
cleanup can resume after a reload. Until a distant chunk loads, old blocks in
it may remain; a later race can start while cleanup outside the new circuit is
still pending. New layouts replace old ones where they overlap. The waiting platform remains.

The race is one lap with the finish at the start position. In the absence of
track checkpoints, a racer must travel at least 200 blocks in their kart and
reach more than 100 blocks from the start before crossing the finish area,
within five blocks horizontally and five vertically. Travel is the accumulated
3D distance between sampled kart positions; recovery and remount teleports do
not count. Both conditions must be met when entering the finish area, not after
passing it. This prevents finishing at the initial spawn, but **does not verify
the full circuit or prevent shortcuts**. Checkpoints and
a precise finish line can be added when their coordinates are available. The
first finisher starts a 60-second deadline; late arrivals spectate until the
next race. If competitors leave, the last racer can still finish, but nobody
is declared a winner when all racers leave without finishing. If nobody finishes
or leaves, there is no race time limit.

A drop of more than 13 blocks below the last safe height returns the kart and
rider to a recent grounded position and clears their velocity. Brief bumps do
not reset the fall distance, and a short recovery cooldown prevents repeated
teleports. A loaded solid surface and either engine contact or close,
near-stationary proximity are used as the safety heuristic; solid ground
outside the generated road can also be considered safe.
In-game physics, kart seating, exact track bounds, safe-point detection,
start spacing, finish detection and recovery all require verification in Bloxd.

### Spectators

Ice Floor, Gift Rain, Snow Race and Snowball Fight use the native spectator gamemode for eliminated
or late players, without a forced follow camera. Spectators are limited to a
350-block 3D radius around the mini-game spawn and are returned there if they
leave it. The game mode is restored when they rejoin play or leave the game.
The official API specifies `WorldGamemode` but does not list its values: the
code uses `"spectator"`, based on the Bloxd gamemode command, and checks the
result with `getPlayerGamemode`; both must be validated in-game. A failed mode
change is logged and retried rather than silently treated as successful.

### Hide & Seek

Spawn: `[1122.5, 1003, 1120.5]` in the new world. At least two players are needed, followed by a
30-second countdown. Every player's inventory is cleared at the start of
each round, including consecutive rounds in the same lobby. If clearing fails,
the round waits and retries before assigning roles or granting abilities.
Everyone returns to the spawn and sees their role for four seconds: Seeker in red or Hider in light blue. The Seeker is blind and
immobilized for 10 seconds; capture is disabled during that time. Hiders
within five blocks of a Seeker are automatically caught, become Seekers, and
return to the spawn. Close clicks and contact also work. Late arrivals become
Seekers. A round ends after eight minutes or when all Hiders are caught.

Seekers have red nametags; Hider and waiting-player nametags are hidden.
Hiders continuously see markers for every Seeker. Every minute, Seekers see
Hider markers for four seconds without distance, and Hiders are warned.
Seekers receive Updraft every 15 seconds and Snowdash every 8 seconds; Hiders
receive them every 30 and 10 seconds respectively.

Outside Snowball Fight and Ice Floor, players use `peacefuladventure`. The full inventory is
closed everywhere while the hotbar remains available. Inventory is cleared on
every lobby arrival, including variation changes; individual games may also
clear it at round boundaries.

Player-initiated block changes are blocked in every variation, including
placement, breaking, and block-state changes handled by `onPlayerChangeBlock`.
This does not prevent changes made by other engine events or World Code.

## Interface

Player-facing messages, NPC labels and instructions are in English. Sidebars,
round notices, role text and leaderboard messages use a shared festive palette
with Bloxd `CustomTextStyling`; the role colors remain red and light blue.
The item display name and description and the variation title are plain strings
because those API fields do not accept `CustomTextStyling`. The styling helpers
are in `src/game/ui.js`.

## Commands

```text
/cp spawn        Return to the hub
/cp <game>       Join a game, e.g. /cp snowball_fight
/cp top          Sync and show the top 20
/cp score        Show your score and rank
```

## Public API

```js
ChristmasParty.enter(playerId, "snowball_fight") // join a mini-game
ChristmasParty.enterSpawn(playerId)              // return to the hub
ChristmasParty.addScore(playerId, 10)            // add points and sync
ChristmasParty.setScore(playerId, 120)           // set score and sync
ChristmasParty.getScore(playerId)                // personal score
ChristmasParty.sync(playerId)                    // sync and return top 20
ChristmasParty.top(playerId)                     // sync and show top 20
ChristmasParty.currentVariation()                // current variation name
```

## Development and deployment

```sh
npm install
npm run build   # regenerate both World Codes
npm run check   # check both bundles and both source trees
npm test        # new-map and original-map unit/end-to-end tests
```

Edit the corresponding source tree, never a generated bundle. After building,
paste the appropriate file from the table above into that world's Bloxd World
Code editor (F8). Each source tree has `core/` for pure logic, `game/` for game
logic and API integrations, and `worldCode.js` for engine callbacks. `tests/`
exercises the new-map bundle and `tests-v1/` exercises the original-map bundle
with a simulated Bloxd API.

The official [Bloxd API documentation](https://bloxd.io/docs/) is the source
of truth for calls, options and callbacks. The actual in-game appearance,
NPC spawning, labels and click/interaction targeting, Snowball Launcher projectile
attribution and infinite firing,
respawning, spectator gamemode and boundary, Gift Rain meshes, ground, warning
markers, squash, scoring and cleanup, Snow Race kart and track physics,
Hide & Seek blindness, movement and markers
still need verification in Bloxd; automated tests cannot simulate its engine.
