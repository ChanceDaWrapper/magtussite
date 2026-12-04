"""The scout's vocabulary: everything the mock-up says about a prospect in words instead of numbers.

Each trait has what a scout says when it's a strength and when it's a weakness, written to follow "He ...".
Schemes, roles, board tiers and the off-the-field notes live here too, so build_scouting.py only decides which to use."""

TIERS = ["Liability", "Shaky", "Solid", "Plus", "Elite"]

# trait -> (when it's good, when it's bad), each a verb phrase that follows "He"
TRAIT = {
    "Arm strength": ("drives the ball to the far hash without a crow hop", "needs his whole body to push it outside the numbers"),
    "Short accuracy": ("puts the quick game on the numbers so receivers catch it in stride", "makes his backs and slot receivers reach on easy throws"),
    "Intermediate accuracy": ("lives in the 10-to-20 window and fits it between levels", "leaves the dig and the seam behind his targets"),
    "Deep ball": ("drops the go ball over the outside shoulder", "underthrows the vertical shots and lets corners recover"),
    "Pocket poise": ("climbs the pocket with his eyes downfield", "drops his eyes the moment the pocket gets muddy"),
    "Throwing on the move": ("stays accurate rolling either way, even off-platform", "loses his base and the ball sails when he's flushed"),
    "Mobility": ("turns busted plays into first downs with his legs", "is a statue once the pocket breaks down"),
    "Football IQ": ("sees it before it happens and plays faster than his timed speed", "is a beat late diagnosing what he's looking at"),
    "Vision": ("sets up blocks patiently and finds the cutback", "bounces runs that were there inside"),
    "Burst": ("hits the hole and is through the second level in a blink", "needs a few steps to get going through the line"),
    "Elusiveness": ("makes the first man miss in a phone booth", "goes down to the first tackler too often"),
    "Power": ("runs through arm tackles and falls forward", "gets stood up at the point of contact"),
    "Ball security": ("keeps it high and tight through traffic", "carries it loose and has put it on the ground"),
    "Receiving": ("catches the ball naturally away from his frame", "fights the ball and is limited to checkdowns"),
    "Pass protection": ("squares up blitzers and knows his assignments", "whiffs on blitz pickup and gets the quarterback hit"),
    "Lead blocking": ("arrives with a bad attitude and clears the hole", "glances off linebackers instead of finishing"),
    "Hands": ("snatches it out of the air and rarely drops one", "lets catchable balls into his chest and off his hands"),
    "Release": ("beats press clean with a plan off the line", "gets jammed and knocked off his timing"),
    "Short routes": ("separates instantly on slants and option routes", "rounds off his breaks underneath"),
    "Intermediate routes": ("sells vertical and snaps off the dig at the sticks", "telegraphs his breaks at the intermediate level"),
    "Deep routes": ("stacks corners and wins over the top", "doesn't threaten defenses vertically"),
    "Contested catches": ("wins the 50/50 balls with strong hands at the catch point", "gets outmuscled at the catch point"),
    "Long speed": ("pulls away from pursuit angles on long runs", "gets caught from behind on the long ones"),
    "After the catch": ("turns a five-yard catch into twenty", "goes down where he catches it"),
    "Route running": ("works leverage and finds the soft spot in zones", "runs a limited route tree with little nuance"),
    "Run blocking": ("seals the edge and moves people in the run game", "gets walked back on run downs"),
    "Speed": ("threatens the seam and makes linebackers turn and run", "can't separate from linebackers down the seam"),
    "Pass sets": ("has smooth kick-slides and patient hands", "opens the gate early and oversets"),
    "Anchor": ("sits down against bull rushes and stops them cold", "gets walked back into the quarterback's lap"),
    "Footwork vs speed": ("mirrors speed rushers around the arc", "gets beat around the corner by quick-twitch rushers"),
    "Drive power": ("rolls his hips and moves defenders off the ball", "stalemates instead of driving"),
    "Reach and pull": ("climbs to the second level and hits moving targets", "whiffs on linebackers in space"),
    "Get-off": ("is out of his stance before the tackle", "is late off the ball and lets blockers get into him first"),
    "Bend and speed": ("flattens around the edge with ankle flexion you can't coach", "runs himself past the quarterback"),
    "Finesse rush": ("has a real counter plan with his hands", "has no move to win when the first one fails"),
    "Power rush": ("converts speed to power and walks tackles back", "gets stonewalled when he goes through a tackle"),
    "Block shedding": ("disengages in time to make the tackle", "stays locked on blocks while the ball goes by"),
    "Tackling": ("wraps up and finishes; ball carriers go down", "dives at ankles and misses in space"),
    "Pursuit": ("runs plays down from the backside", "gives up on plays away from him"),
    "Instincts": ("is always around the football and reads plays early", "bites on misdirection and play action"),
    "Range": ("covers sideline to sideline", "can't get to the perimeter in time"),
    "Hitting": ("changes the play with the violence of his hits", "hits soft and lets runners fall forward"),
    "Shedding blocks": ("knocks blockers off and fills his gap", "gets swallowed by climbing linemen"),
    "Man coverage": ("carries backs and tight ends step for step", "gets lost in man assignments"),
    "Zone coverage": ("sinks to his landmarks and reads the quarterback", "loses track of threats crossing his zone"),
    "Blitzing": ("times his blitzes and gets home", "telegraphs the pressure and gets picked up"),
    "Press": ("reroutes receivers at the line with violent hands", "lunges in press and gets beat clean"),
    "Hips and change of direction": ("flips his hips without losing a step", "is stiff turning and gives up separation at the break"),
    "Ball skills": ("high-points the ball and turns breakups into picks", "drops the interceptions that come his way"),
    "Run support": ("comes downhill and fits the run like a linebacker", "takes poor angles into the box"),
    "Leg strength": ("has range from anywhere past midfield", "lacks the leg to be trusted from long range"),
    "Accuracy": ("splits the uprights with a repeatable stroke", "sprays kicks when the operation isn't perfect"),
    "Composure": ("is ice in big moments", "tightens up when the game is on the line"),
    "Snapping": ("delivers a tight spiral every time", "has had snaps sail on him"),
    "Strength": ("holds up against interior rushers after the snap", "gets pushed back into the operation"),
    "Coverage": ("is first downfield on punt coverage", "is a step slow getting into coverage"),
}

# ---------- trait notes (the Film room is the one place a trait's tape phrase appears) ----------
LEAD_GOOD = ["", "On tape, ", "Every week, ", "Consistently, ", "When he's right, ", "Down after down, ", "Against good teams too, "]
LEAD_BAD = ["", "Too often, ", "At times, ", "Against good teams, ", "When he's tired, ", "Late in games, ", "When he's rushed, "]
CLOSE = {
    4: ["Rare for the position.", "Best in the class at it.", "You don't see this often.", "It's his calling card.", "NFL-ready right now."],
    3: ["Wins with it.", "A real strength.", "He can lean on it.", "It'll play on Sundays.", "Coaches will trust it."],
    1: ["Inconsistent: shows it, then loses it.", "Needs work.", "Hit or miss.", "Good one snap, gone the next.", "Not there yet."],
    0: ["Teams will attack it.", "The biggest hole in his game.", "It will get exposed early.", "He'll have to hide it.", "A real problem right now."],
}
# a Solid trait still gets something to say, with the trait's name in it
SOLID = ["Gets by on {t}; it won't decide a game either way.", "{T} {is} fine. Not a reason to draft him, not a reason to pass.",
         "Average {t} for the position, and that's okay.", "{T} {is} functional. Coaches won't scheme around it.",
         "His {t} {does} the job without standing out.", "Middle of the pack on {t}; better coaching could nudge it up.",
         "{T}: plain, dependable, unremarkable.", "Nothing to write home about on {t}, nothing to worry about either."]

# ---------- the bull and bear cases say what a trait means at the next level, not what the tape shows ----------
BULL = ["Pro-ready {t}: that part of his game plays on day one.", "His {t} gives him a role even if the rest takes time.",
        "{T}: the trait that gets him drafted.", "Coaches can build his early role around his {t}.",
        "{T} {is} ready for NFL starters.", "His {t} {is} already better than some veterans'."]
BEAR = ["NFL starters will test his {t} right away.", "{T} {limit} where a team can play him.",
        "Needs a year of coaching on {t} before he's trusted.", "If his {t} {doesnt} improve, he's a backup.",
        "Teams will game-plan around his {t}.", "{T} {is} the reason he could slide."]
FLASH = "He flashes {t}: the good reps are good enough to bet on."

# ---------- headline adjectives by player type, plus a qualifier for long shots ----------
ARCH_ADJ = {"Speed": ["bendy", "twitchy", "explosive"], "Power": ["heavy-handed", "physical", "powerful"], "Pass Protector": ["technician", "patient", "polished"],
            "Agile": ["light-footed", "athletic", "nimble"], "Field General": ["cerebral", "poised", "heady"], "Strong Arm": ["big-armed", "gunslinging"],
            "Scrambler": ["elusive", "dual-threat"], "Improviser": ["creative", "playmaking"], "Deep Threat": ["vertical", "field-stretching"],
            "Slot": ["shifty", "quick-twitch"], "Possession": ["reliable", "sure-handed"], "Run Stopper": ["stout", "downhill", "physical"],
            "Zone": ["instinctive", "rangy"], "Man to Man": ["sticky", "competitive"], "Hybrid": ["versatile", "chess-piece"], "Elusive": ["slippery", "shifty"],
            "Receiving": ["versatile", "pass-catching"], "Nose": ["wide-bodied", "immovable"], "Accurate": ["steady", "reliable"], "Blocking": ["blue-collar", "tough"],
            "Utility": ["do-it-all", "versatile"], "Physical": ["physical", "big-bodied"], "Playmaker": ["electric", "dynamic"], "Vertical": ["seam-stretching", "athletic"],
            "Pass Coverage": ["rangy", "fluid"], "Run Support": ["downhill", "hard-hitting"]}
LONGSHOT_ADJ = ["raw but", "unpolished but", "under-the-radar", "late-blooming"]
NOUN = {"QB": "quarterback", "RB": "running back", "FB": "fullback", "WR": "receiver", "TE": "tight end", "OT": "tackle",
        "IOL": "interior lineman", "EDGE": "edge rusher", "DT": "interior defender", "LB": "linebacker", "CB": "corner",
        "S": "safety", "K": "kicker", "P": "punter", "LS": "long snapper"}
OFFENSE = {"QB", "RB", "FB", "WR", "TE", "OT", "IOL"}

SCHEMES = {
    "QB": [("West Coast timing offense", ["Field General"]), ("Play-action shot offense", ["Strong Arm"]), ("Air Raid spread", ["Improviser"]), ("Designed QB-run offense", ["Scrambler"])],
    "RB": [("Outside zone", ["Elusive"]), ("Gap and power", ["Power"]), ("Spread passing game", ["Receiving"])],
    "FB": [("Gap and power", ["Blocking"]), ("Play-action heavy", ["Utility"]), ("Spread", [])],
    "WR": [("Vertical shot offense", ["Deep Threat"]), ("West Coast timing", ["Physical"]), ("RPO and quick game", ["Playmaker"]), ("Slot-heavy 11 personnel", ["Slot"])],
    "TE": [("In-line 12 personnel", ["Blocking"]), ("Play-action boot game", ["Possession"]), ("Move / flex tight end", ["Vertical"])],
    "OT": [("Wide zone", ["Agile"]), ("Gap and power", ["Power"]), ("Pass-heavy spread", ["Pass Protector"])],
    "IOL": [("Wide zone", ["Agile"]), ("Gap and power", ["Power"]), ("Pass-heavy spread", ["Pass Protector"])],
    "EDGE": [("Wide-9 4-3 end", ["Speed"]), ("4-3 strong-side end", ["Power"]), ("Two-gap 5-technique", ["Run Stopper"])],
    "DT": [("One-gap 3-technique", ["Power"]), ("Penetrating under tackle", ["Speed"]), ("Two-gap nose", ["Nose"])],
    "LB": [("4-3 Mike", ["Field General"]), ("Coverage nickel backer", ["Pass Coverage"]), ("Downhill 3-4 inside backer", ["Run Stopper"])],
    "CB": [("Press-man", ["Man"]), ("Cover-3 zone", ["Zone"]), ("Nickel slot", ["Slot"])],
    "S": [("Single-high center field", ["Zone"]), ("Two-high quarters", ["Hybrid"]), ("Box / robber", ["Run Support"])],
    "K": [("Cold-weather outdoor team", ["Power"]), ("Dome team", ["Accurate"]), ("Kickoff specialist role", ["Power"])],
    "P": [("Cold-weather outdoor team", ["Power"]), ("Directional, pin-it-deep unit", ["Accurate"]), ("Rugby-style coverage unit", [])],
    "LS": [("Field-goal operation", ["Accurate"]), ("Punt coverage unit", ["Power"]), ("Bad-weather team", ["Power"])],
}

# one board label (a merged grade, projection and verdict) per verdict
BOARD = {"Rare, day-one star": "Blue-chip", "Pro Bowl-level starter early": "Top-15 talent", "Year-one starter": "First-round grade",
         "Starter within two years": "Day-two starter", "Rotation player with upside": "Day-two/three swing",
         "Backup with special-teams value": "Day-three value", "Late-round developmental": "Late-round flier",
         "Priority free agent": "Undrafted watch list"}
TOP_VERDICTS = {"Rare, day-one star", "Pro Bowl-level starter early", "Year-one starter"}
LONGSHOT = {"Late-round developmental", "Priority free agent", "Backup with special-teams value"}
ROLES = {
    "Rare, day-one star": ("Day-one starter and a focal point of the game plan", "In the Pro Bowl conversation"),
    "Pro Bowl-level starter early": ("Starter from the opener", "One of the better {n}s in the league"),
    "Year-one starter": ("Starter by midseason", "Locked-in, every-down starter"),
    "Starter within two years": ("Rotation and situational snaps", "Starter"),
    "Rotation player with upside": ("Package player who rotates in", "Fringe starter if the tools click"),
    "Backup with special-teams value": ("Core special-teamer", "Reliable backup who can spot-start"),
    "Late-round developmental": ("Practice squad or game-day inactive", "Depth piece with a role"),
    "Priority free agent": ("Fighting for a roster spot in camp", "Practice-squad regular, or a surprise"),
}
OPINIONS = ["Top-10 talent", "Mid first", "Late first", "Day two", "Day three", "Free-agent grade"]
PROJ_OPINION = {"Top 10": 0, "Round 1": 1, "Round 2": 3, "Round 3": 3, "Rounds 4–5": 4, "Rounds 6–7": 4}
PROJ_SHORT = {"Top 10": "Top 10", "Round 1": "Rd 1", "Round 2": "Rd 2", "Round 3": "Rd 3", "Rounds 4–5": "Rd 4–5", "Rounds 6–7": "Rd 6–7"}

# ---------- the scouting room: why a team is higher, lower, or in line ----------
ROOM_HIGH_NEED = ["We need a {n} badly; he's worth the reach.", "Fills our biggest hole. We'd take him early.", "Our {g} room is thin. He'd start for us.",
                  "Exactly what our {g} group is missing."]
ROOM_HIGH_TRAIT = ["His {t} {is} pro-ready. We'd take him early.", "Our coaches fell for his {t}.", "His {t} {is} worth betting on.", "Higher than most: the {t} sold us."]
ROOM_LOW_SET = ["Love the player, but we're set at {g}.", "Good prospect, wrong year for us at {g}.", "Not a need. We'd pass at that price."]
ROOM_LOW_TRAIT = ["Can't get past his {t}.", "His {t} {drop} him on our board.", "We need to see his {t} fixed first.", "Lower than most: his {t} {scare} our coaches."]
ROOM_EVEN = ["Right where the board has him.", "Fair value. No strong feelings.", "Likes the player, not the price.", "Would take him if he's there.",
             "In line with everyone else.", "Our grade matches the buzz.", "No surprises in our report.", "Good player, fair price.",
             "We'd be happy, not thrilled.", "A safe pick in that range.", "Our area scout and cross-checker agree.", "Exactly what the tape says he is.",
             "Value pick if he slides a few spots.", "Wouldn't reach, wouldn't pass.", "Our coaches signed off on the grade.", "Fine player. Fits the range."]

# ---------- notebook quotes: each one on a different subject ----------
Q_STRENGTH = ["I was at the {opp} game. Nobody on the field matched his {t}.", "Put on any third down and watch his {t}. That's a pro.",
              "Our area guy keeps sending me {t} clips. He's right.", "His {t} {jump} off the tape. You don't need to rewind.",
              "Ask anyone who saw him live: the {t} {is} real."]
Q_WORRY = ["{T} {worry} me against NFL speed.", "I want to see his {t} against better competition.", "If his {t} {doesnt} get fixed, he's a backup.",
           "His {t}: the thing we keep debating in the room.", "You can coach {t}, but not by September."]
Q_MAKEUP = ["Sat with him for an hour. {x}", "His coaches couldn't say enough. {x}", "The background work was easy. {x}", "Talked to three people at the school. {x}"]
Q_FIT = ["Put him in {s} and he's a different player.", "He's {s} guy. Somebody running that will love him.", "Wrong system and he busts. Right one, {s}, and he sticks."]
Q_COMP = ["Best case, I see some {c} in him.", "His tape reminds me of a young {c}.", "Everybody says {c}. I don't hate it."]

# ---------- off the field ----------
CHARACTER = ["Quiet, lead-by-example type", "Vocal in the locker room; teammates follow him", "Coaches rave about him without being asked",
             "Some maturity questions early in college, none lately", "Low-maintenance pro; just wants to ball", "Grinder from a football family",
             "Walked on and earned a scholarship", "First in his family to go to college", "Mentors the younger players at his position"]
INTERVIEW_OFF = ["Aced the whiteboard; drew up the protection calls from memory", "Knew every route concept the coaches threw at him"]
INTERVIEW_DEF = ["Aced the whiteboard; taught the defense back to the coaches", "Called out the offense's tells from his own tape"]
INTERVIEW_LOW = ["Struggled to recall the install on the whiteboard", "Got lost when coaches changed the call"]
INTERVIEW = ["Polished and prepared; no surprises", "Nervous early, warmed up once the tape came on", "Honest about his flaws, which teams liked",
             "Brought his own notes on his tape", "Short answers; hard to read", "Talked ball for an hour; coaches didn't want to leave",
             "Asked as many questions as he answered", "Came across as confident without being cocky"]
WORK = ["First one in the building, per his position coach", "Does the work; nobody's worried", "Has had to be pushed at times",
        "Weight-room standout", "Film junkie; texts coaches cut-ups at midnight", "Trains year-round with a private coach", "Stays late after every practice"]
INJURIES = ["high-ankle sprain", "shoulder sprain", "hamstring strain", "broken hand", "turf toe", "concussion", "torn meniscus", "sports hernia", "MCL sprain"]
CLEAN = ["Clean. Nothing flagged.", "Clean bill of health.", "Nothing on the medical sheet.", "Passed every check.", "No missed games, no surgeries."]
BACKGROUND = ["{cls} out of {home}; {seasons} seasons and {starts} starts in college", "Grew up in {home}; {starts} career starts across {seasons} seasons",
              "{home} native; started {starts} games for {school}"]

# ---------- stock through the process: notes that match the time of year ----------
STOCK_PHASES = ["Summer scouting", "Early season", "Late season", "All-star week", "Combine", "Pro day"]
STOCK = {
    "Summer scouting": {1: ["Area scouts flagged him as a name to watch", "Showed up on summer lists as a sleeper", "Preseason buzz from his own coaches"],
                        0: ["A name on the list, nothing more", "Known quantity going into the year", "Quiet summer"],
                        -1: ["Barely on the radar", "Off most summer lists", "Questions about his role going into the year"]},
    "Early season": {1: ["Opened the year with his best tape yet", "Hot start got scouts to his games", "Played up to a top opponent early"],
                     0: ["Steady start", "Did his job in September", "Nothing new in the first month"],
                     -1: ["Slow start to the year", "Struggled in an early marquee game", "Missed time early"]},
    "Late season": {1: ["Finished the year as his conference's best at his spot", "Put on the tape that moved him up boards", "Dominated down the stretch"],
                    0: ["Consistent through November", "Finished the year the way he started", "Held serve"],
                    -1: ["Faded late in the year", "Rough November against good teams", "Quiet finish"]},
    "All-star week": {1: ["Won his one-on-ones all week", "Coaches left the practices talking", "The talk of the week"],
                      0: ["Held his own in practice", "Solid week, no fireworks", "Skipped the game, but nothing lost"],
                      -1: ["Got beat in one-on-ones", "Looked a step behind in practice", "Teams wanted more from him"]},
    "Combine": {1: ["Tested the way his tape looks", "Lit up the drills", "Measured bigger and faster than expected"],
                0: ["Tested about where people thought", "No surprises in Indy", "Interviews went fine, drills were average", "Measured in right at his listed size", "Did position drills only", "Middle of the pack in testing", "Met with a dozen teams; no fireworks"],
                -1: ["Testing didn't match the tape", "Slow times raised questions", "Skipped drills; teams wanted to see more"]},
    "Pro day": {1: ["Ran again and erased the doubts", "Position coaches came away impressed", "Teams scheduled private visits after"],
                0: ["Checked the boxes", "Stood on his combine numbers", "Routine workout", "Ran position drills only; looked smooth", "Caught up with a few teams for dinner", "Did what he needed to", "Quiet day; nothing changed"],
                -1: ["Pulled up in a drill", "Didn't help himself", "Few decision-makers showed up"]},
}

# ---------- film room: best and worst tape, signature plays, drills ----------
TAPE_GOOD = {
    "QB": ["Picked apart {opp} from a clean pocket and under pressure alike.", "Led a two-minute drive against {opp} that NFL coaches keep rewinding."],
    "RB": ["Ran through {opp}'s front seven all afternoon.", "Broke three tackles on a fourth-quarter run that iced it against {opp}."],
    "FB": ["Cleared the hole on every short-yardage snap against {opp}.", "Opened the lane on the game-winning run against {opp}."],
    "WR": ["{opp}'s top corner couldn't stay with him.", "Made two contested grabs in traffic to beat {opp}."],
    "TE": ["Owned the middle of the field against {opp}.", "Sealed the edge in the run game and caught everything against {opp}."],
    "OT": ["{opp}'s best rusher never got home.", "Pitched a shutout in pass protection against {opp}."],
    "IOL": ["Moved {opp}'s nose tackle off the ball all game.", "Picked up every stunt {opp} threw at him."],
    "EDGE": ["Lived in {opp}'s backfield.", "Wrecked {opp}'s game plan by himself."],
    "DT": ["Collapsed the pocket against {opp} snap after snap.", "Ate double teams and still made plays against {opp}."],
    "LB": ["Was everywhere against {opp}.", "Read {opp}'s run game before the snap."],
    "CB": ["Shadowed {opp}'s best receiver and won.", "Two pass breakups and a pick against {opp}."],
    "S": ["Erased {opp}'s deep shots.", "Flew downhill against {opp}'s run game all day."],
    "K": ["Drilled a long one in the wind at {opp}.", "Perfect day in a hostile stadium at {opp}."],
    "P": ["Flipped the field every time against {opp}.", "Pinned {opp} deep all afternoon."],
    "LS": ["Flawless operation in the rain at {opp}.", "Made the tackle on punt coverage against {opp}."],
}
TAPE_BAD = {
    "QB": ["{opp}'s pressure rattled him into bad decisions.", "Missed open throws all day against {opp}."],
    "RB": ["{opp} bottled him up at the line.", "Put the ball on the ground against {opp}."],
    "FB": ["Whiffed on lead blocks against {opp}.", "Got stood up in the hole against {opp}."],
    "WR": ["{opp}'s press coverage took him out of the game.", "Drops killed two drives against {opp}."],
    "TE": ["Got pushed around as a blocker by {opp}.", "Disappeared from the passing game against {opp}."],
    "OT": ["{opp}'s speed rusher lived in the backfield.", "Gave up pressure all game against {opp}."],
    "IOL": ["Got walked back into the quarterback by {opp}.", "Lost to stunts all game against {opp}."],
    "EDGE": ["{opp}'s left tackle locked him up.", "Invisible against {opp}."],
    "DT": ["Got moved off the ball by {opp}'s double teams.", "No push all game against {opp}."],
    "LB": ["Got caught in the wash against {opp}.", "{opp} picked on him in coverage."],
    "CB": ["Got beat deep twice by {opp}.", "{opp} targeted him all game, and it worked."],
    "S": ["Took bad angles against {opp}.", "Got caught peeking in the backfield by {opp}."],
    "K": ["Missed two makeable kicks at {opp}.", "Shanked one at the worst moment against {opp}."],
    "P": ["Outkicked his coverage against {opp}.", "Shanked two against {opp}."],
    "LS": ["Sailed a snap against {opp}.", "Got beat in coverage against {opp}."],
}
TAPE_GOOD_TAIL = ["The reel every team asked about.", "Grown-man tape.", "Looked like the best player on the field.", "Took over the second half."]
TAPE_BAD_TAIL = ["Teams will have this tape on a loop.", "A reminder he's not a finished product.", "The tape his critics point to.", "Rough afternoon."]
SIGNATURE = {
    "QB": ["Third-and-12 against {opp}: escaped the rush, reset, and threw a strike 40 yards downfield.", "Back-shoulder dime against {opp} with a linebacker in his face."],
    "RB": ["A 60-yard run against {opp} where he made four guys miss in a phone booth.", "Hurdled a safety against {opp} and kept going."],
    "FB": ["Pancaked a linebacker on the goal line against {opp}.", "Rumbled 30 yards on a trick-play catch against {opp}."],
    "WR": ["One-handed grab over a corner's back against {opp}.", "Turned a five-yard slant into a 70-yard score against {opp}."],
    "TE": ["Caught a seam ball over a safety, then carried two defenders 10 yards against {opp}.", "Pancaked an edge rusher, then caught the two-point try against {opp}."],
    "OT": ["Third-and-long against {opp}: their best rusher tried speed, a spin and a bull. Nothing worked.", "Drove a defensive end 15 yards downfield against {opp}."],
    "IOL": ["Pulled, sealed a linebacker and sprung a 40-yard run against {opp}.", "Picked up a late twist that would have been a sack against {opp}."],
    "EDGE": ["Strip-sack against {opp}: dipped under the tackle and took the ball with him.", "Beat a double team and sacked {opp}'s quarterback on fourth down."],
    "DT": ["Split a double team and dropped {opp}'s back for a loss.", "Bull-rushed the center into the quarterback against {opp}."],
    "LB": ["Read screen, beat the block and stuffed it for a loss against {opp}.", "Ran down a receiver from the far hash against {opp}."],
    "CB": ["Jumped an out route and took it back for six against {opp}.", "Pinned a back-shoulder throw to the receiver's hip against {opp}."],
    "S": ["Robbed a post route in the end zone against {opp}.", "Blew up a screen at the line against {opp}."],
    "K": ["A 55-yarder into the wind to beat {opp}.", "Onside kick recovery that saved the game against {opp}."],
    "P": ["A 60-yard bomb that rolled dead at {opp}'s 2.", "Ran for a first down on a fake against {opp}."],
    "LS": ["Made a touchdown-saving tackle on a punt return against {opp}.", "Perfect operation on a game-winning kick against {opp}."],
}
DRILLS = {
    "QB": ["footwork reps under a pass-rush machine", "quarterback-coach work on his base", "progression drills with a full route tree"],
    "RB": ["blitz pickup reps", "ball-security circuits", "route running with the receivers"],
    "FB": ["lead-block reps against linebackers", "catching drills", "special-teams work"],
    "WR": ["release work against press", "route detail with a position coach", "hand-catching drills"],
    "TE": ["blocking reps with the offensive line", "route detail against zone", "contested-catch drills"],
    "OT": ["hand-placement work", "kick-slide reps against speed", "run-game footwork"],
    "IOL": ["anchor reps against bull rushers", "stunt and twist recognition", "second-level footwork"],
    "EDGE": ["building a counter move", "hand-fighting reps", "run-defense technique"],
    "DT": ["pad-level drills", "double-team reps", "pass-rush plan work"],
    "LB": ["key-and-diagnose film work", "coverage drops", "block-shedding reps"],
    "CB": ["press technique", "hip-flip drills", "tackling form"],
    "S": ["angle drills", "eye-discipline film work", "tackling in space"],
    "K": ["long-range reps", "pressure kicks with crowd noise", "kickoff placement"],
    "P": ["directional punting", "hang-time reps", "handling bad snaps"],
    "LS": ["snap-velocity work", "coverage sprints", "bad-weather reps"],
}
WATCH = {
    "QB": ["How he handles the first free rusher", "Third-and-long: does he force it or check it down?", "His feet when the first read is covered"],
    "RB": ["Patience behind the line on inside zone", "Blitz pickup on third down", "What happens after first contact"],
    "FB": ["Finishing lead blocks", "Hands on checkdowns", "Special-teams effort"],
    "WR": ["His release against press on the boundary", "Hands in traffic over the middle", "How he finishes routes when he's not the read"],
    "TE": ["Whether he can hold up on the edge in the run game", "Leverage in his routes against zone", "Hands on contested throws"],
    "OT": ["His set against wide speed rushers", "Recovery when he gets beat early", "Second-level blocks in the run game"],
    "IOL": ["Anchor against bull rushes", "Handling stunts and twists", "Climbing to linebackers in time"],
    "EDGE": ["Get-off on third down", "His counter when the first move stalls", "Setting the edge against the run"],
    "DT": ["Pad level at the snap", "Holding up against double teams", "Effort on plays away from him"],
    "LB": ["Read-steps against play action", "Taking on climbing guards", "Carrying backs out of the backfield"],
    "CB": ["Hips at the top of the route", "Ball skills at the catch point", "Tackling in run support"],
    "S": ["Angles to the ball in deep coverage", "Fitting the run downhill", "Communication pre-snap"],
    "K": ["Operation time and consistency", "Kickoff depth and hang", "Late-game kicks"],
    "P": ["Hang time and direction", "Handling bad snaps", "Pinning inside the 20"],
    "LS": ["Snap velocity and spiral", "Getting downfield on coverage", "Consistency in bad weather"],
}
ROLES_ADDRESS = ["Area scout", "Regional director", "Personnel exec", "College scouting director", "Assistant GM", "Cross-checker"]

# combine words by kind of drill: a bench press is strong, not explosive
DRILL_WORDS = {"speed": ["Blazing", "Fast", "Average", "Slow", "Plodding"], "jump": ["Explosive", "Springy", "Average", "Heavy-legged", "Grounded"],
               "power": ["Strong", "Above average", "Average", "Light", "Weak"], "agility": ["Sudden", "Quick", "Average", "Tight", "Stiff"]}
DRILL_KIND = {"forty": "speed", "split": "speed", "vert": "jump", "broad": "jump", "bench": "power", "cone": "agility", "shuttle": "agility"}
