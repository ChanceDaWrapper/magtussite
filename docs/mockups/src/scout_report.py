"""The written scouting report: what an area scout who watched the tape would put on paper.

How the writing works (and why it stays small):
  Every graded trait has a short core verdict for when it's a strength, a middling trait or a weakness, plus a list
  of qualifiers. A qualifier is one sentence with a condition on the player's other ratings, his measurables or his
  production: "elite release, BUT light for the position" becomes "physical press corners can slow him down, because
  he doesn't have the play strength to rip through once they're on him". A trait's paragraph is its core verdict
  plus the qualifiers that are true of this player, so two receivers with the same grade read differently when they
  win in different ways. Nothing is said that the ratings don't back up.

  The library holds roughly 90 trait entries and about 600 sentences. Paragraphs are assembled at build time, so the
  page stores only the finished text for each prospect, never a rating.

Ratings are read against the other players at his position in this class (a percentile), the way a scout grades a
player against the position rather than on a fixed scale.
"""
import hashlib
import random


def rng(*seed):
    return random.Random(int(hashlib.sha256("|".join(map(str, seed)).encode()).hexdigest()[:12], 16))


class Rat:
    """One prospect's hidden ratings and measurables, read against his position group in the class."""

    def __init__(self, row, pool, p):
        self.r, self.pool, self.pr = row, pool, p
        c = p.get("combine") or {}
        self.ht, self.wt, self.arm, self.hand, self.forty = p["ht"], p["wt"], c.get("arm") or 0, c.get("hand") or 0, c.get("forty")
        self.pos = p["posLabel"]

    def v(self, k):
        return self.wt if k == "wt" else self.ht if k == "ht" else float(self.r.get(k) or 0)

    def p(self, k):
        vals, x = self.pool[k], self.v(k)
        return 100 * (sum(1 for y in vals if y < x) + .5 * sum(1 for y in vals if y == x)) / len(vals)

    def hi(self, k, q=70):
        return self.p(k) >= q

    def lo(self, k, q=30):
        return self.p(k) <= q


class T:
    def __init__(self, hi, lo, mid, pb, nb, *q, n=None):
        self.hi, self.lo, self.mid, self.pb, self.nb, self.q, self.n = hi, lo, mid, pb, nb, q, n


GOOD = lambda t: t >= 3  # noqa: E731
BAD = lambda t: t <= 1  # noqa: E731

# ---------------------------------------------------------------- QUARTERBACK
L = {}
L["QB", "Arm strength"] = T(
    ["The arm is a real weapon. He drives the deep out from the far hash on a line, and the ball doesn't die late in the down when his feet aren't set.",
     "He has a live, easy arm: throws most college quarterbacks have to wind up for come off his hand with a flick of the wrist."],
    ["Arm strength limits the playbook. The deep out and the far-hash comeback hang long enough for corners to drive on them.",
     "He has to put his whole body into anything outside the numbers, and the velocity still isn't there on tight-window throws."],
    ["There's enough arm to make every throw in a normal game plan; he just won't fit balls into windows most quarterbacks can't."],
    "Live arm; makes the far-hash throws", "Arm strength shrinks the playbook outside the numbers",
    (lambda x, t: GOOD(t) and x.lo("ThrowAccuracyDeep"), "The catch is that the arm runs ahead of the touch. He throws everything hard, and his deep shots come out as fastballs instead of balls a receiver can run under."),
    (lambda x, t: GOOD(t) and x.hi("ThrowOnTheRun"), "The arm travels with him, too: he can flip it 40 yards downfield while rolling to his left, which is rare."),
    (lambda x, t: BAD(t) and x.hi("ThrowAccuracyShort"), "He makes up for it with timing underneath; the ball is out early, so the velocity matters less on short routes."),
    (lambda x, t: BAD(t) and x.ht <= 73, "Add in his height and he's a quick-game, rhythm-offense quarterback."),
    (lambda x, t: GOOD(t) and x.hi("Strength"), "He's thick through the lower half and can shrug off a free rusher's arm and still put velocity on the throw."),
)
L["QB", "Short accuracy"] = T(
    ["Ball placement on the quick game is excellent. Slants and sticks arrive on the receiver's front shoulder, so he catches in stride and keeps running.",
     "He's a rhythm thrower underneath: the ball is out on the last step of the drop and exactly where it needs to be."],
    ["He misses easy throws. Backs and slot receivers have to reach behind them or dig balls out of their shoelaces on routes that should be layups.",
     "Accuracy on the short stuff comes and goes; he'll string together five perfect throws, then sail a wide-open flat route."],
    ["Accurate enough underneath to keep the chains moving, though he puts it where the receiver can catch it rather than where he can run with it."],
    "On-time, on-target in the quick game", "Misses layups in the short game",
    (lambda x, t: GOOD(t) and x.lo("ThrowPower"), "That accuracy is his answer to a modest arm: he wins with timing and touch, not velocity."),
    (lambda x, t: BAD(t) and x.hi("ThrowPower"), "Part of the problem is that he throws everything hard; he hasn't learned to take something off the short ones."),
    (lambda x, t: GOOD(t) and x.hi("Awareness"), "He knows where his hot throw is before the snap, so the ball comes out on time against the blitz."),
)
L["QB", "Intermediate accuracy"] = T(
    ["This is where he makes his money. The dig, the deep over and the seam arrive between the second and third levels, before the safety can close.",
     "He throws receivers open in the 10-to-20-yard window, releasing before the break instead of waiting to see it."],
    ["Throws between the levels are a problem. The dig and the seam arrive behind or high, which is how linebackers get their hands on balls.",
     "He waits to see receivers come open over the middle instead of throwing them open, and by then the window is closing."],
    ["Generally on target in the middle of the field, but he'd rather take the checkdown than rip one between the linebackers and the safeties."],
    "Throws receivers open over the middle", "Late and off-target between the levels",
    (lambda x, t: GOOD(t) and x.hi("PlayAction"), "He's lethal off play-action: the fake pulls the linebackers up and he hits the void right behind them."),
    (lambda x, t: BAD(t) and x.hi("ThrowAccuracyShort"), "He's comfortable underneath, so an offense can hide this early by living in the quick game."),
    (lambda x, t: GOOD(t) and x.lo("ThrowUnderPressure"), "The caveat is pressure. With a clean pocket he's surgical over the middle, but these are the first throws to go when someone is in his face."),
)
L["QB", "Deep ball"] = T(
    ["He throws a beautiful deep ball, dropping it over the outside shoulder so the receiver never has to break stride.",
     "Downfield touch is a strength. He can layer it over a linebacker and in front of a safety, or put air under it on a go route."],
    ["Deep accuracy is a concern. The vertical shots come up short, which lets corners recover and turns touchdowns into pass breakups.",
     "He doesn't throw receivers open deep; the ball either sails out of bounds or hangs for the safety."],
    ["He hits enough deep shots to keep safeties honest, though the placement on go routes isn't consistent."],
    "Throws a catchable deep ball with touch", "Deep shots come up short or sail",
    (lambda x, t: GOOD(t) and x.hi("ThrowPower"), "With the arm to match, he makes a defense defend every blade of grass vertically."),
    (lambda x, t: GOOD(t) and x.lo("ThrowPower"), "It's touch more than arm: he has to start the throw early and let it float, so he needs receivers who track the ball well."),
    (lambda x, t: BAD(t) and x.hi("ThrowPower"), "It isn't the arm, it's the touch. He throws vertical routes like a fastball and they fly past his receivers."),
)
L["QB", "Pocket poise"] = T(
    ["He's calm in a muddy pocket. He climbs away from the edge rush with his eyes downfield and delivers with someone bearing down on him.",
     "Pressure doesn't speed up his clock. He'll stand in, take the hit and make the throw, and he slides just enough to buy a second."],
    ["He gets jittery under pressure. Once the pocket starts to close he drops his eyes to the rush and looks for a way out instead of a receiver.",
     "He feels pressure that isn't there: he bails from clean pockets and turns routine dropbacks into scrambles."],
    ["He handles pressure like most quarterbacks his age: he'll make the throw if the pocket holds and take the sack rather than force one when it doesn't."],
    "Stands in and delivers under pressure", "Eyes drop to the rush; bails from clean pockets",
    (lambda x, t: t >= 2 and x.hi("BreakSack"), "He's also hard to bring down. Rushers who get there don't always finish, because he keeps his feet through arm tackles."),
    (lambda x, t: x.lo("BreakSack", 20), "When rushers do get to him he goes down easily, so pressure turns into sacks at a high rate."),
    (lambda x, t: BAD(t) and x.hi("Speed"), "His instinct is to run, and he's fast enough that it sometimes works, but he leaves throws on the field doing it."),
    (lambda x, t: GOOD(t) and x.ht >= 76, "His height helps: he sees over the line instead of having to find throwing lanes."),
)
L["QB", "Throwing on the move"] = T(
    ["He's a natural on the move. On bootlegs and scrambles he squares his shoulders and the ball stays on target, going either direction.",
     "He makes off-platform throws with velocity, flicking it across his body or dropping his arm angle to get around a rusher."],
    ["Accuracy falls apart outside the pocket. Once he's flushed he loses his base and the ball sails.",
     "He needs to be set to throw; bootlegs and rollouts aren't something an offense can lean on yet."],
    ["Accurate enough on designed rollouts, but the across-the-body, off-schedule throws aren't his game."],
    "Accurate on the move, either direction", "Loses accuracy once he's flushed",
    (lambda x, t: GOOD(t) and x.hi("Speed"), "Combine that with his legs and he's a problem once a play breaks down: defenders have to respect the run and the throw at once."),
    (lambda x, t: GOOD(t) and x.lo("Speed"), "He isn't fast, but he doesn't need to be; he extends plays a few steps at a time and keeps his eyes downfield."),
    (lambda x, t: BAD(t) and x.hi("Speed"), "That makes his speed less useful than it looks. He escapes the pocket fine, but once he's out, running is his only real option."),
)
L["QB", "Mobility"] = T(
    ["He's a real threat with his legs. Designed runs are part of his game, and when a play breaks down he turns it into a first down.",
     "He moves like a skill player, so rushers have to keep contain, which slows down the whole pass rush."],
    ["He's a statue. There's no escape element, so the protection has to hold or the play is over.",
     "Limited mobility means he can't extend plays; when the pocket breaks down, it's a throwaway or a sack."],
    ["Mobile enough to slide in the pocket and steal a first down when the defense turns its back, but he isn't a runner."],
    "Legs are a real part of the offense", "No escape element when the pocket breaks",
    (lambda x, t: GOOD(t) and x.hi("Strength"), "He's built to take hits as a runner and finishes runs instead of sliding."),
    (lambda x, t: GOOD(t) and x.lo("Awareness"), "The one concern is that he leans on it too early, taking off before he's worked through his reads."),
    (lambda x, t: BAD(t) and x.hi("ThrowUnderPressure"), "He makes up for it by standing in and delivering; he'd rather take the hit than leave the pocket."),
)
L["QB", "Football IQ"] = T(
    ["He plays like a fourth-year pro. He sets protections, checks out of bad plays and knows where the ball is going before the snap.",
     "Anticipation is his best friend: he reads late safety rotations and throws to where the receiver will be, not where he is."],
    ["He's slow through his reads. He locks on to his first option, and disguised coverages fool him.",
     "The mental side is behind. He needs a defined read and a quick answer, and he struggles once a defense rotates late."],
    ["He handles a normal progression and rarely makes a reckless decision, but he isn't moving safeties with his eyes yet."],
    "Pre-snap command; plays ahead of the defense", "Locks on to his first read",
    (lambda x, t: GOOD(t) and x.hi("PlayAction"), "He sells a play fake as well as anyone in the class, and he knows exactly which linebacker he's trying to move."),
    (lambda x, t: BAD(t) and x.hi("ThrowPower"), "The danger is that his arm convinces him he can fit it anywhere, and he forces throws into coverage."),
    (lambda x, t: GOOD(t) and x.lo("ThrowPower"), "It's what lets him play faster than his arm: he throws before the break, so the ball gets there in time."),
)

# ---------------------------------------------------------------- RUNNING BACK / FULLBACK
L["HB", "Vision"] = T(
    ["He sees the run develop. On zone plays he presses the line, stays patient and makes one cut when the crease opens, often a backside cutback nobody else sees.",
     "Rare feel for his blocking: he presses the hole before he cuts, which gives his linemen angles on defenders."],
    ["He doesn't trust what he sees. He bounces runs outside that were there inside, and he misses the cutback.",
     "Vision is the question. His eyes get stuck on the front side of the play and he runs into the backs of his linemen."],
    ["He takes what's blocked and gets what's there, without creating extra yards by setting up blocks."],
    "Patient, sees the cutback", "Bounces runs that were there inside",
    (lambda x, t: GOOD(t) and x.lo("Acceleration"), "The patience has to be there, because he doesn't have breakaway burst; he wins by being in the right lane, not by outrunning anyone."),
    (lambda x, t: GOOD(t) and x.hi("Acceleration"), "Once he sees it, he's through it. The vision and the burst work together."),
    (lambda x, t: BAD(t) and x.hi("Speed"), "He tries to win with speed instead of reading his blocks, and against good defenses the edge isn't there."),
)
L["HB", "Burst"] = T(
    ["He goes from zero to full speed in two steps. Once he plants, he's through the hole before the linebackers can fill it.",
     "Explosive. A crease that gets another back three yards gets him fifteen, because he's into the second level before anyone reacts."],
    ["He needs a runway. It takes him a few steps to get going, and holes close before he's through them.",
     "There's no explosion through the line. He runs at one speed and pursuit catches up."],
    ["Quick enough to hit the hole on time, without the second gear that turns good runs into long ones."],
    "Explosive through the hole", "Needs a runway to get going",
    (lambda x, t: GOOD(t) and x.hi("Speed"), "And he keeps going. The long speed is there too, so he finishes runs in the end zone."),
    (lambda x, t: GOOD(t) and x.lo("Speed"), "It's a short-area burst, though; in the open field, safeties with good angles track him down."),
    (lambda x, t: BAD(t) and x.hi("wt"), "At his size he's a downhill, between-the-tackles runner who gets better once he's moving."),
)
L["HB", "Elusiveness"] = T(
    ["He makes defenders miss in a phone booth: a jump cut, a spin or a quick stutter, and the first tackler is grabbing air.",
     "Some of the best feet in the class. He changes direction without gearing down, so tacklers can't square him up."],
    ["He doesn't make people miss. The first defender with a clean angle usually brings him down.",
     "His cuts are long and rounded; he can't make a sharp move without slowing down."],
    ["He'll make the occasional defender miss in space, but he isn't someone you scheme touches for in the open field."],
    "Makes the first man miss in tight quarters", "Goes down to the first clean angle",
    (lambda x, t: GOOD(t) and x.lo("Trucking"), "He isn't a power runner, so when there's nowhere to go he gets stopped; he needs space to work."),
    (lambda x, t: GOOD(t) and x.hi("JukeMove") and x.hi("SpinMove"), "It's a full toolbox: a sharp jump cut, a spin when he's hit high, and the balance to come out of both."),
    (lambda x, t: BAD(t) and x.hi("Trucking"), "He'd rather run through someone than around them, and with his power that's usually the right call."),
)
L["HB", "Power"] = T(
    ["He runs angry. Arm tackles don't bring him down, and he finishes every run falling forward for two or three more.",
     "Real contact balance: defenders bounce off him, and it takes two or three to drag him down."],
    ["He gets stood up at the point of contact. When there's no crease, he doesn't create yards on his own.",
     "He goes down on first contact too often, which makes him a poor fit for short yardage."],
    ["He falls forward and breaks the occasional arm tackle, but he isn't a battering ram."],
    "Runs through arm tackles, falls forward", "Stopped at first contact",
    (lambda x, t: GOOD(t) and x.hi("StiffArm"), "The stiff arm is a weapon; he uses it to keep defensive backs off his legs on runs to the sideline."),
    (lambda x, t: GOOD(t) and x.lo("wt", 35), "It's surprising at his size. He plays heavier than he weighs, with a low center of gravity."),
    (lambda x, t: BAD(t) and x.hi("wt", 65), "Frustrating at his size; he has the frame but runs upright and doesn't use it."),
    (lambda x, t: GOOD(t) and x.hi("wt", 65), "He's built for it, and he's a natural goal-line and short-yardage back."),
)
L["HB", "Ball security"] = T(
    ["He protects the ball: high and tight through traffic, and he switches hands on the run without thinking about it.",
     "Ball security is a non-issue. He carries it like his job depends on it."],
    ["Ball security is a real worry. He carries it loose, away from his body, and he has put it on the ground in big moments.",
     "He fights for extra yards with the ball exposed, which is how fumbles happen."],
    ["Generally secure, with a couple of careless fumbles that came from fighting for extra yards."],
    "Ball is high and tight", "Carries it loose; fumbles in traffic",
    (lambda x, t: BAD(t) and x.hi("Trucking"), "It's tied to how he runs: he lowers his shoulder with the ball swinging free."),
)
L["HB", "Receiving"] = T(
    ["He's a real weapon in the passing game. He runs actual routes out of the backfield (angles, wheels, option routes) and catches with his hands.",
     "Natural hands. He catches away from his body and turns upfield in one motion, so a checkdown becomes a run in space."],
    ["He isn't much of a receiver. He catches with his body, and the routes are limited to the flat and the checkdown.",
     "He fights the ball; anything not thrown right into his chest is an adventure."],
    ["Reliable on screens and checkdowns, but he isn't going to split out and beat a linebacker."],
    "Real receiver out of the backfield", "Limited to checkdowns; catches with his body",
    (lambda x, t: GOOD(t) and x.hi("ShortRouteRunning"), "He can line up wide and run a real route tree, which puts linebackers in a bad spot."),
    (lambda x, t: GOOD(t) and x.hi("Agility"), "Once he catches it in space, linebackers can't stay in front of him."),
)
L["HB", "Pass protection"] = T(
    ["He's a three-down back because of his blocking. He finds the blitzer, squares up and stones linebackers in the hole.",
     "Advanced in protection: he reads the blitz before the snap and takes on rushers with technique instead of diving at their legs."],
    ["Pass protection is a problem. He misses pickups and ducks his head into contact, so he'll come off the field on passing downs.",
     "He wants nothing to do with blitzing linebackers; he throws a shoulder and hopes."],
    ["Willing in protection and usually in the right spot, though bigger linebackers can drive him back into the quarterback."],
    "Trusted in blitz pickup", "Liability in blitz pickup",
    (lambda x, t: GOOD(t) and x.lo("wt"), "He isn't big, but he gets low and wins with leverage."),
    (lambda x, t: BAD(t) and x.hi("wt"), "He has the size for it; it's technique and want-to."),
    (lambda x, t: GOOD(t) and x.hi("Awareness"), "He sees pressure coming like a quarterback does, and he'll point out the free rusher before the snap."),
)
L["HB", "Football IQ"] = T(
    ["He knows the whole offense, not just his part. He's rarely in the wrong spot and coaches trust him on third down.",
     "A smart runner: he knows where the cutback is supposed to come from and when to just take what's there."],
    ["He's a beat late mentally. He freelances on runs and blows assignments in protection.",
     "He doesn't always know where he's supposed to be, which keeps him off the field on passing downs."],
    ["He knows his assignments and doesn't make many mental mistakes, without adding anything beyond them."],
    "Assignment-sound; trusted on third down", "Freelances and blows assignments",
)
L["FB", "Lead blocking"] = T(
    ["He's a battering ram on lead plays. He finds the linebacker in the hole and drives through him instead of just getting in his way.",
     "He arrives with a bad attitude: square, low, and finishing until the whistle."],
    ["He glances off linebackers instead of moving them. He gets to the hole on time but doesn't win the collision.",
     "He's late to his landmarks and ends up blocking whoever is in front of him instead of the right man."],
    ["He gets to the right man and gets in his way; he won't blow up the hole, but he won't blow the play either."],
    "Wins the collision in the hole", "Glances off linebackers",
    (lambda x, t: GOOD(t) and x.hi("Strength"), "He's strong enough to handle a lineman who falls off a block, not just linebackers."),
    (lambda x, t: BAD(t) and x.lo("wt"), "He's light for the job, and bigger linebackers stack him up in the hole."),
)
L["FB", "Power"] = T(
    ["Hand him the ball on a short-yardage dive and he falls forward for the yard. He's hard to bring down head-on."],
    ["He isn't a ball carrier. He goes down on contact and doesn't move the pile."],
    ["He'll get the tough yard if the hole is there, without moving a pile on his own."],
    "Moves the pile on short yardage", "No threat with the ball",
)
L["FB", "Hands"] = T(
    ["A real outlet: he catches the flat route cleanly and turns upfield before the linebacker can react."],
    ["His hands are stiff. He isn't someone an offense throws to."],
    ["Catches what's thrown to him in the flat; nothing fancy."],
    "Reliable outlet in the flat", "Stiff hands",
)
L["FB", "Ball security"] = L["HB", "Ball security"]
L["FB", "Football IQ"] = L["HB", "Football IQ"]

# ---------------------------------------------------------------- WIDE RECEIVER
L["WR", "Release"] = T(
    ["His release is a weapon. He has a real plan off the line (a jab, a hesitation, a quick swipe of the hands) and he varies it so corners can't sit on one move.",
     "Corners have a hard time getting a clean hand on him. He's off the line fast and onto his landmark, so the timing of the play is never thrown off."],
    ["Getting off the line is the problem. Corners who press him knock him off his route, and the quarterback's timing goes with it.",
     "He doesn't have a plan at the line yet; he runs into the jam instead of working around it."],
    ["He gets off the line fine against off coverage; against real press it's a coin flip."],
    "Varied, deceptive release off the line", "Gets knocked off his route by press",
    (lambda x, t: GOOD(t) and x.lo("Strength", 40), "It's at its best against lighter, finesse corners. Physical press corners who land their hands first can slow him down, because he doesn't have the play strength to rip through once they're on him; he has to win with his feet before contact."),
    (lambda x, t: GOOD(t) and x.hi("Strength"), "He's strong enough to win through contact too: if a corner does get hands on him, he swipes them off and keeps his line."),
    (lambda x, t: BAD(t) and x.hi("Strength"), "He has the strength to fight through the jam; what's missing is the footwork, and that can be coached."),
    (lambda x, t: t >= 2 and x.hi("Agility", 75), "Quick feet at the line. One jab gets corners to open their hips early."),
    (lambda x, t: t <= 2 and x.ht >= 75 and x.lo("Agility", 40), "He's a long strider who takes a beat to get going, so a free release from a stack or bunch alignment helps him."),
)
L["WR", "Short routes"] = T(
    ["He's a technician underneath. Slants, outs and option routes all look the same for three steps, then he snaps it off and he's open.",
     "He separates instantly on short routes: sharp, sudden breaks with no wasted steps, so the ball can come out on time."],
    ["He rounds off his short routes. The break on the slant and the out drifts, which gives defenders time to drive on the ball.",
     "Underneath routes are sloppy; he telegraphs the break by slowing down before it."],
    ["He gets open underneath against zone, but doesn't create much separation on short routes against tight man coverage."],
    "Sudden, sharp breaks underneath", "Rounds off his breaks underneath",
    (lambda x, t: GOOD(t) and x.hi("ChangeOfDirection"), "It's his feet. He changes direction without gearing down, which is what makes the breaks so sharp."),
    (lambda x, t: GOOD(t) and x.ht >= 75, "That's unusual at his size; big receivers don't often sink their hips like this."),
    (lambda x, t: BAD(t) and x.ht >= 75, "Like a lot of tall receivers, he's long-legged and slow getting in and out of breaks."),
    (lambda x, t: GOOD(t) and x.lo("Speed", 35), "He isn't a burner, and underneath he doesn't need to be; he's open before speed comes into it."),
)
L["WR", "Intermediate routes"] = T(
    ["He works the middle of the field like a veteran. He sells vertical, snaps off the dig at the sticks and sits down in the soft spots of zone.",
     "He stems at defenders to set up his breaks, so the comeback and the dig come open the way they're drawn up."],
    ["He telegraphs his breaks at the intermediate level, and defenders drive on the dig before he's out of it.",
     "The middle of the field is a work in progress; his depth varies and he drifts out of the window."],
    ["Reliable over the middle against zone, without the nuance to beat good man coverage consistently."],
    "Sets up breaks with his stem", "Telegraphs intermediate breaks",
    (lambda x, t: GOOD(t) and x.hi("Awareness"), "He reads coverage on the move: he settles in the window against zone and breaks away from leverage against man."),
    (lambda x, t: GOOD(t) and x.hi("CatchInTraffic"), "And he'll catch it with a linebacker closing on him; he isn't afraid of the middle."),
    (lambda x, t: BAD(t) and x.hi("Speed"), "Right now he's a straight-line speed player who needs to learn to use that speed to set up his breaks."),
)
L["WR", "Deep routes"] = T(
    ["He wins over the top. He stacks corners, gets on top of their leverage and tracks the ball over either shoulder.",
     "A real vertical threat: he sets corners up with his stem, then leans and separates down the sideline."],
    ["He doesn't threaten a defense deep. Corners sit on his routes because he isn't going to run past them.",
     "Deep routes are a problem; he struggles to track the ball and lets defenders back into the play."],
    ["He can take the top off now and then, but defenses won't rotate a safety his way."],
    "Stacks corners and wins over the top", "No vertical threat",
    (lambda x, t: GOOD(t) and x.hi("Speed"), "The speed is real. Corners have to open their hips early against him, which opens up the comebacks and curls."),
    (lambda x, t: GOOD(t) and x.lo("Speed", 40), "He isn't a burner; he wins deep with technique and stacking, not raw speed."),
    (lambda x, t: BAD(t) and x.hi("Speed"), "That's the frustrating part: the speed is there, but he runs his deep routes at one tempo with no stem to set them up."),
)
L["WR", "Hands"] = T(
    ["Strong, reliable hands. He catches the ball away from his body and never lets it into his chest.",
     "He snatches it out of the air, and quarterbacks can trust him on third down because drops aren't part of his game."],
    ["Drops are a real issue. He lets the ball into his body and looks upfield before he's secured it.",
     "He's a body catcher, and the concentration drops show up on easy throws."],
    ["Reliable on routine throws, with the occasional concentration drop."],
    "Strong, reliable hands", "Concentration drops on easy throws",
    (lambda x, t: BAD(t) and x.hi("CatchInTraffic"), "It's strange, because he makes the tough catches in traffic; it's the easy ones he drops."),
    (lambda x, t: GOOD(t) and x.hand >= 9.75, "Big hands ({hand}-inch) help; the ball sticks."),
)
L["WR", "Contested catches"] = T(
    ["He wins 50/50 balls. He attacks the ball at its highest point and has the strength to rip it away from defensive backs.",
     "A quarterback's best friend on contested throws: even when he's covered, he's open."],
    ["He gets outmuscled at the catch point; when a defender gets a hand in, the ball usually comes out.",
     "He shies away from contact at the catch point, so contested balls go the other way."],
    ["He'll come down with some contested catches, but he isn't someone you throw to when he's covered."],
    "Wins at the catch point", "Loses 50/50 balls",
    (lambda x, t: GOOD(t) and x.hi("Jumping"), "Outstanding body control and leaping ability; he high-points balls defenders can't reach."),
    (lambda x, t: GOOD(t) and x.ht >= 76, "His size makes him a natural red-zone target."),
    (lambda x, t: BAD(t) and x.ht >= 75, "Disappointing at his size; he doesn't play to his height."),
    (lambda x, t: GOOD(t) and x.ht <= 71, "He plays much bigger than his height: he times his jump well and has strong hands."),
)
L["WR", "Long speed"] = T(
    ["He's a true burner who pulls away from pursuit angles.", "Top-end speed is real; once he's even with a corner, he's past him."],
    ["Long speed is a problem. He gets caught from behind and doesn't make corners respect the deep ball.", "He doesn't have the speed to separate downfield."],
    ["Enough speed to keep corners honest, but he isn't running away from anyone."],
    "Real top-end speed", "Can't separate with speed",
    (lambda x, t: GOOD(t) and x.forty, "The {forty} he ran at the combine shows up on tape."),
    (lambda x, t: GOOD(t) and x.lo("Acceleration", 40), "He takes a few steps to get going; he's a long strider who builds up speed."),
    (lambda x, t: BAD(t) and x.hi("Acceleration"), "He's quick off the line, but the top gear isn't there."),
)
L["WR", "After the catch"] = T(
    ["He turns a five-yard catch into twenty. He's slippery in the open field and makes the first man miss.",
     "He's dangerous with the ball in his hands; screens and quick throws are basically handoffs to him."],
    ["He goes down where he catches it. There isn't much creativity or power once the ball is in his hands.",
     "He doesn't create yards after the catch; he catches it and falls forward."],
    ["Picks up a few extra yards after the catch, without being someone you design screens for."],
    "Dangerous with the ball in his hands", "Goes down where he catches it",
    (lambda x, t: GOOD(t) and x.hi("BreakTackle"), "He's also strong enough to run through arm tackles from defensive backs."),
    (lambda x, t: GOOD(t) and x.lo("BreakTackle", 35), "It's all elusiveness; he doesn't run through anyone, so he needs space."),
    (lambda x, t: GOOD(t) and x.hi("KickReturn", 75), "That carries over to the return game, which gives him a role from day one."),
)

# ---------------------------------------------------------------- TIGHT END
L["TE", "Hands"] = T(
    ["Soft, reliable hands. He catches the ball in traffic over the middle and holds on through contact."],
    ["Drops are a concern. He lets throws into his pads and loses concentration when he hears footsteps."],
    ["Dependable hands on the throws he should catch."],
    "Soft hands in traffic", "Drops when he hears footsteps",
    (lambda x, t: GOOD(t) and x.hand >= 10, "Big hands ({hand}-inch); balls stick."),
)
L["TE", "Route running"] = T(
    ["He runs routes like a big receiver: sharp breaks, good tempo and the feel to sit down against zone.",
     "He knows how to get open against linebackers; he sets them up with his stem and breaks away from their leverage."],
    ["He's a limited route runner: a seam, a stick route and a lot of drifting.",
     "His routes are rounded and slow, and linebackers stay in his hip pocket."],
    ["He gets open against zone, but man coverage gives him trouble."],
    "Big-receiver route running", "Limited route tree",
    (lambda x, t: GOOD(t) and x.hi("Speed"), "Linebackers can't run with him and safeties can't push him around; that's the matchup problem every offense wants."),
    (lambda x, t: BAD(t) and x.hi("RunBlock"), "He's a blocker first who is still learning to run routes."),
)
L["TE", "Contested catches"] = T(
    ["A big target who wins at the catch point; he boxes out defenders like a power forward."],
    ["For his size, he doesn't win enough contested catches."],
    ["He wins some contested catches with his size, without being a true jump-ball option."],
    "Boxes out defenders at the catch point", "Doesn't use his size at the catch point",
    (lambda x, t: GOOD(t) and x.ht >= 77, "In the red zone he's a matchup nightmare."),
)
L["TE", "Release"] = T(
    ["He gets off the line cleanly when linebackers try to jam him, and chips don't slow him down."],
    ["Linebackers re-route him at the line and knock him off his path."],
    ["He gets into his route fine unless someone gets a good jam on him."],
    "Clean release against jams", "Gets re-routed at the line",
)
L["TE", "Run blocking"] = T(
    ["He's a legitimate in-line blocker. He seals the edge, drives defensive ends off the ball and finishes blocks.",
     "He moves people. He can block a defensive end one-on-one, which lets an offense run to his side without help."],
    ["He's a receiver in a tight end's body. He catches defenders instead of driving them, and ends toss him aside.",
     "He doesn't hold up at the point of attack; the run game can't go his way."],
    ["Functional in-line, though he's better on the move than head-up on a defensive end."],
    "True in-line blocker", "Can't hold up in-line",
    (lambda x, t: GOOD(t) and x.hi("Strength"), "He's strong at the point of attack; ends can't set the edge against him."),
    (lambda x, t: BAD(t) and x.lo("wt"), "He's light for in-line work; he'll need to add weight or play as a flexed, move tight end."),
    (lambda x, t: GOOD(t) and x.hi("Speed"), "That's rare for a tight end who can also run, which makes him a true two-way tight end."),
)
L["TE", "Pass protection"] = T(
    ["He can stay in and block a defensive end on passing downs without help, which is rare for a tight end."],
    ["He shouldn't be asked to block edge rushers one-on-one."],
    ["He can chip and help, but leaving him alone on an end is a risk."],
    "Can handle an end in pass pro", "Can't be left on an edge rusher",
)
L["TE", "Speed"] = T(
    ["He's a seam-stretcher: linebackers can't run with him and safeties have to respect him over the top."],
    ["He doesn't run well enough to threaten the seam; he's a short-area target."],
    ["Enough speed to get down the seam against linebackers, not safeties."],
    "Stretches the seam", "No seam threat",
    (lambda x, t: GOOD(t) and x.forty, "He ran {forty} at the combine, which is receiver speed in a tight end's frame."),
)
L["TE", "Football IQ"] = T(
    ["Smart and assignment-sound. He adjusts routes to coverage and knows his blocking rules cold."],
    ["He makes mental mistakes: wrong splits, missed blocking assignments, and routes that don't match the coverage."],
    ["He knows his assignments and doesn't hurt you mentally."],
    "Assignment-sound", "Mental errors in the details",
)

# ---------------------------------------------------------------- OFFENSIVE LINE
L["OL", "Pass sets"] = T(
    ["His pass sets are polished. He gets depth without opening the gate, keeps his hands inside and stays balanced.",
     "He's patient in protection: he lets rushers come to him, doesn't lunge and punches with timing."],
    ["His pass sets are inconsistent. He oversets to the outside and gives up the inside counter, or opens his hips too early.",
     "He lunges and leans in protection, and rushers use it to pull him off balance."],
    ["Sound in pass protection, with the occasional lapse when a rusher wins with his first move."],
    "Patient, polished pass sets", "Oversets and lunges in protection",
    (lambda x, t: GOOD(t) and x.arm >= 34, "His {arm}-inch arms help a lot; rushers can't get into his body before his punch lands."),
    (lambda x, t: BAD(t) and 0 < x.arm <= 32.5, "Short arms ({arm}-inch) make it worse; rushers get into his chest before he can land his hands."),
    (lambda x, t: GOOD(t) and x.hi("Awareness"), "He passes off stunts and twists smoothly and rarely gets fooled by a blitz."),
)
L["OL", "Anchor"] = T(
    ["He sits down against power and stops bull rushes cold. Rushers who try to go through him get stuck.",
     "His anchor is outstanding: he drops his hips, absorbs the rush and gives his quarterback a clean pocket to step into."],
    ["He gets walked back. Strong rushers bull him straight into the quarterback's lap.",
     "His anchor is the problem; power rushers collapse the pocket right through him."],
    ["He holds up against most power, though stronger rushers can push him back a step or two."],
    "Stops bull rushes cold", "Gets walked back by power",
    (lambda x, t: GOOD(t) and x.lo("Agility", 40), "He's a power player first; quick rushers who stay off his body give him more trouble than the big ones."),
    (lambda x, t: BAD(t) and x.lo("wt"), "He's light for the position and needs to add functional weight to hold up against NFL power."),
    (lambda x, t: BAD(t) and x.hi("Strength"), "The strength is there; it's his pad level. He gets tall and gives up leverage."),
)
L["OL", "Footwork vs speed"] = T(
    ["He mirrors {rushers} with ease. Quick, light feet, and he redirects without crossing over.",
     "Speed doesn't scare him. He gets out of his stance quickly and cuts off the corner before rushers can bend it."],
    ["{Rushers} give him trouble. He doesn't have the foot speed to cut them off, so he ends up lunging or holding.",
     "He's slow out of his stance, and quick rushers beat him before he's set."],
    ["He handles speed adequately, though the quickest {rushers} can beat him to the spot."],
    "Mirrors speed with light feet", "Beaten to the spot by speed",
    (lambda x, t: GOOD(t) and x.lo("Strength", 40), "He's a finesse protector who wins with his feet; power rushers who get under his pads are the problem."),
    (lambda x, t: BAD(t) and x.hi("Strength") and x.pos == "OT", "He may be best inside at guard, where his strength matters more and he isn't on an island against speed."),
)
L["OL", "Run blocking"] = T(
    ["He's a dominant run blocker who takes over at the point of attack.",
     "He works to the second level, seals linebackers and finishes his run blocks."],
    ["He gets walked back on run downs and doesn't win the line of scrimmage.", "He catches defenders rather than moving them."],
    ["A functional run blocker who gets in the way more than he moves people."],
    "Wins the line of scrimmage in the run game", "Loses the line of scrimmage on run downs",
    (lambda x, t: GOOD(t) and x.hi("RunBlockPower") and x.lo("RunBlockFinesse", 45), "Gap and power schemes suit him best; he'd rather drive a man straight off the ball than reach him."),
    (lambda x, t: GOOD(t) and x.hi("RunBlockFinesse") and x.lo("RunBlockPower", 45), "He's a zone blocker who wins with angles and positioning rather than raw power."),
    (lambda x, t: BAD(t) and x.hi("RunBlockPower"), "The power is there when he gets his hands on a man; it's the angles and the timing of his run blocks that are off."),
)
L["OL", "Drive power"] = T(
    ["He rolls his hips through contact and moves defenders off the ball; double teams with him collapse the line.",
     "He plays with violence and finishes blocks on the ground."],
    ["He doesn't generate movement; he stalemates instead of driving.", "He blocks upright and lacks the leg drive to move bigger defenders."],
    ["He gets some push without dominating."],
    "Moves people off the ball", "Stalemates instead of driving",
    (lambda x, t: GOOD(t) and x.hi("ImpactBlocking"), "There's a mean streak; he's looking for someone to put on the ground."),
    (lambda x, t: GOOD(t) and x.lo("RunBlock", 35), "He has to land his hands first, though; when he misses his fit, the power never comes into it."),
)
L["OL", "Reach and pull"] = T(
    ["He's athletic in space. He can reach a shaded defender, climb to linebackers and pull across the formation.",
     "On pulls he gets around the corner on time and squares up his target."],
    ["He's a phone-booth blocker. Asked to pull or reach, he's late and misses his target.",
     "He struggles to climb to the second level and hit moving targets."],
    ["He can execute pulls and reaches, but he isn't an asset in space."],
    "Athletic puller and climber", "Struggles in space",
    (lambda x, t: GOOD(t) and x.hi("wt", 70), "That kind of movement is rare for a lineman his size."),
    (lambda x, t: GOOD(t) and x.hi("Acceleration"), "His first step is quick enough to reach a defender lined up outside him."),
)
L["OL", "Football IQ"] = T(
    ["He's the lineman who makes the calls. He knows the protection, sees stunts coming and gets the line on the same page.",
     "Assignment-sound; he doesn't get fooled by twists or late blitzes."],
    ["He's late to recognize stunts and blitzes, and the mental errors lead to free rushers.", "Games up front confuse him."],
    ["Dependable mentally, with the usual young-player hiccups against exotic pressure."],
    "Sees stunts and blitzes early", "Late to pick up stunts and blitzes",
    (lambda x, t: GOOD(t) and x.pos == "IOL", "He has the makeup to play center and handle the calls."),
)

# ---------------------------------------------------------------- DEFENSIVE LINE
L["DL", "Get-off"] = T(
    ["His get-off is explosive. He's moving at the snap, and {blk} are still in their stance when he's into their chest.",
     "A rare first step. He times the snap and puts {blk} on their heels before they can set."],
    ["He's slow off the ball; {blk} get set and get their hands on him before he's out of his stance.",
     "His get-off is a step behind, which takes away his best rushing tool."],
    ["His first step is good enough without being a weapon."],
    "Explosive first step", "Slow off the ball",
    (lambda x, t: GOOD(t) and x.lo("Strength", 40), "He wins with quickness. If a blocker gets his hands on him, he has trouble getting off."),
    (lambda x, t: GOOD(t) and x.pos == "DT", "That kind of quickness from an interior lineman blows plays up in the backfield before they start."),
)
L["DL", "Bend and speed"] = T(
    ["He has the hips and ankles to bend the edge. He dips under a tackle's hands and flattens to the quarterback without losing speed.",
     "Real speed around the edge, and he can turn the corner on a tight angle."],
    ["He's stiff. He rounds his rush around the edge and the tackle can push him past the quarterback.",
     "There's no bend to his rush; he can't turn the corner tightly."],
    ["He can threaten the edge without elite bend."],
    "Bends the edge without losing speed", "Stiff; rounds his rush",
    (lambda x, t: GOOD(t) and x.pos == "DT", "Rare for an interior lineman; he'll get edge snaps on passing downs."),
    (lambda x, t: BAD(t) and x.hi("PowerMoves"), "He isn't going to win around the edge, so he has to win through blockers."),
)
L["DL", "Finesse rush"] = T(
    ["His hands are polished. He has a real rush plan (a swipe, a club-rip, an inside spin) and he chains his moves together.",
     "He's a technician with his hands; tackles rarely get a clean punch on him."],
    ["He doesn't have a plan. When his first move doesn't work, he's stuck.", "His hands are raw; he relies on athleticism instead of technique."],
    ["He has a couple of moves he trusts, but no real counter yet."],
    "Polished rush plan with counters", "No rush plan or counter",
    (lambda x, t: GOOD(t) and x.hi("Acceleration"), "With his first step the hand work doesn't even have to be perfect; he's already on the blocker's edge."),
    (lambda x, t: BAD(t) and x.hi("Acceleration"), "Right now he's living off his get-off. Once blockers learn to set against it, he'll need a counter."),
)
L["DL", "Power rush"] = T(
    ["He collapses the pocket with power, converting speed to power and walking blockers back into the quarterback.",
     "His bull rush is violent: he gets his hands inside and drives {blk} straight back."],
    ["He lacks the strength to push the pocket; once a blocker anchors, his rush stalls.", "There's no power element to his rush."],
    ["He can push the pocket now and then without a dominant bull rush."],
    "Walks blockers back with power", "No power to his rush",
    (lambda x, t: GOOD(t) and x.arm >= 34, "His long arms ({arm}-inch) help him lock out blockers."),
    (lambda x, t: BAD(t) and x.lo("wt"), "He's light for the position and needs to add strength to rush through blockers."),
)
L["DL", "Block shedding"] = T(
    ["He sheds blocks quickly. He controls blockers with his hands, finds the ball and gets off to make the tackle.",
     "He's strong at the point of attack and disengages to make plays in the run game."],
    ["Once a blocker gets his hands on him, he's stuck. Runs come right at him.", "He gets washed out of plays; he doesn't disengage."],
    ["He holds the point and gets off blocks without dominating."],
    "Controls and sheds blockers", "Gets washed out by run blocks",
    (lambda x, t: GOOD(t) and x.pos == "DT" and x.hi("wt"), "He eats up double teams, which frees the linebackers behind him."),
    (lambda x, t: BAD(t) and x.hi("Speed"), "He's a rush-first player who will need to be protected on early downs."),
)
L["DL", "Tackling"] = T(
    ["A reliable finisher. When he gets there the ball carrier goes down, and he often knocks the ball loose."],
    ["He misses tackles in the backfield; he arrives out of control and the runner slips away."],
    ["He finishes most of the plays he gets to."],
    "Finishes in the backfield", "Misses tackles in the backfield",
)
L["DL", "Pursuit"] = T(
    ["He plays with a relentless motor and chases plays down from the backside."],
    ["His pursuit is lacking; once a play goes away from him, he stops."],
    ["He chases when the play is close, but he isn't running down plays from the backside."],
    "Relentless backside pursuit", "Stops when the play goes away",
    (lambda x, t: GOOD(t) and x.lo("Stamina", 35), "The only issue is that he can't keep it up for a whole game; he needs a rotation."),
)
L["DL", "Instincts"] = T(
    ["He diagnoses plays quickly. He sniffs out screens, feels down blocks and reads the play before it develops."],
    ["He's slow to read the run and gets caught by misdirection and trap blocks."],
    ["He reads the basic run game fine, but misdirection still gets him."],
    "Reads blocks and screens early", "Fooled by traps and misdirection",
)

# ---------------------------------------------------------------- LINEBACKER
L["LB", "Instincts"] = T(
    ["His instincts are excellent. He reads his keys, triggers downhill and beats blockers to the spot.",
     "He's a step ahead mentally: he diagnoses run or pass immediately and plays faster than he times."],
    ["He's a beat late diagnosing plays, and play-action freezes him.",
     "Misdirection and play-action pull him out of position, which leaves holes behind him."],
    ["He reads his keys and gets to the right spot, without jumping plays before they happen."],
    "Reads his keys and triggers fast", "Late to diagnose; bites on play-action",
    (lambda x, t: GOOD(t) and x.lo("Speed", 40), "It's what makes up for ordinary speed; he gets there because he left first."),
    (lambda x, t: BAD(t) and x.hi("Speed"), "He's an athlete still playing on reaction rather than recognition. The speed covers some mistakes, for now."),
)
L["LB", "Range"] = T(
    ["He covers sideline to sideline; outside runs end with him in the picture.",
     "Real range: ball carriers who get to the edge find him already there."],
    ["Range is limited. He's a between-the-tackles player who can't run down outside runs."],
    ["He has enough range to make plays outside the tackles when he reads it right."],
    "Sideline-to-sideline range", "Limited to between the tackles",
    (lambda x, t: GOOD(t) and x.forty, "He ran {forty} at the combine and plays at that speed."),
    (lambda x, t: BAD(t) and x.hi("Tackle"), "He's a sure tackler in the box, just not in space."),
)
L["LB", "Tackling"] = T(
    ["A reliable wrap-up tackler. He breaks down, gets his head across and brings ball carriers down."],
    ["He misses too many tackles: he lunges, drops his head and runners bounce off."],
    ["A dependable tackler on the plays in front of him."],
    "Reliable wrap-up tackler", "Misses tackles; lunges",
)
L["LB", "Hitting"] = T(
    ["He's a thumper. Ball carriers feel him, and he changes the tone of a game with his hits."],
    ["He's a drag-down tackler without much pop."],
    ["He delivers a solid blow without being an intimidator."],
    "Thumper; ball carriers feel him", "No pop on contact",
    (lambda x, t: GOOD(t) and x.lo("Tackle", 40), "The flip side is that he goes for the big hit instead of wrapping up, and he misses some."),
)
L["LB", "Shedding blocks"] = T(
    ["He takes on blockers with his hands and gets off them; guards climbing to the second level don't erase him."],
    ["Once a lineman climbs to him, he's out of the play.", "He tries to run around blockers instead of taking them on, which opens running lanes."],
    ["He can get off blocks, but linemen who square him up win more than they should."],
    "Takes on and sheds climbing linemen", "Erased by climbing linemen",
    (lambda x, t: BAD(t) and x.lo("wt"), "He's light for the position, so a downhill thumper role isn't for him."),
)
L["LB", "Man coverage"] = T(
    ["He can cover tight ends and backs in man; he flips his hips and stays on top of routes."],
    ["He can't cover tight ends or backs one-on-one, and offenses will go looking for him."],
    ["He can hold up in man on backs, though good tight ends get the better of him."],
    "Can carry tight ends in man", "Targeted in man coverage",
)
L["LB", "Zone coverage"] = T(
    ["He drops to his zone with depth, reads the quarterback's eyes and breaks on the ball."],
    ["He's lost in zone: his drops are shallow and he gets caught looking into the backfield."],
    ["He gets to his zone and keeps things in front of him."],
    "Gets depth and reads the quarterback in zone", "Shallow, late zone drops",
)
L["LB", "Blitzing"] = T(
    ["He's a weapon as a blitzer. He times the snap, finds the gap and closes on the quarterback."],
    ["He doesn't add much as a pass rusher."],
    ["He can get home on a well-designed blitz."],
    "Times and finishes blitzes", "Nothing as a rusher",
    (lambda x, t: GOOD(t) and x.hi("Acceleration"), "His first step makes him a natural on delayed blitzes."),
)

# ---------------------------------------------------------------- CORNERBACK / SAFETY
L["CB", "Man coverage"] = T(
    ["He's a sticky man corner who mirrors receivers through their breaks.",
     "He lives in the receiver's hip pocket and doesn't panic with his back to the ball."],
    ["Man coverage is a problem; receivers separate from him at the top of their routes.",
     "He gives up too much separation in man, especially on breaking routes."],
    ["He holds up in man against most receivers, but the quick ones get separation at the top of routes."],
    "Sticky in man coverage", "Gives up separation in man",
    (lambda x, t: GOOD(t) and x.lo("Speed", 40), "He isn't a burner, so vertical speed receivers will need safety help over the top."),
    (lambda x, t: GOOD(t) and x.ht >= 73, "He's a big corner who can match up with tall outside receivers."),
    (lambda x, t: GOOD(t) and x.ht <= 70, "He isn't big, so taller receivers can win at the catch point."),
)
L["CB", "Zone coverage"] = T(
    ["He reads the quarterback's eyes in zone and breaks on throws early; he's always in the right spot."],
    ["In zone he gets caught looking into the backfield and receivers run behind him."],
    ["He's sound in zone and keeps things in front of him."],
    "Reads the quarterback in zone", "Peeks into the backfield in zone",
)
L["CB", "Press"] = T(
    ["He's physical at the line. He jams receivers, re-routes them and wrecks the timing of the play.",
     "He gets his hands on receivers and controls them, especially outside receivers who rely on a clean release."],
    ["He doesn't press well. When he tries to jam, he gets beat at the line."],
    ["He can press, but his jam isn't consistent."],
    "Physical press at the line", "Beaten when he presses",
    (lambda x, t: GOOD(t) and x.hi("Strength"), "He's strong enough to jam bigger receivers."),
    (lambda x, t: GOOD(t) and x.lo("Speed", 40), "If the jam misses, he doesn't have the recovery speed to catch up, so he has to be precise."),
    (lambda x, t: BAD(t) and x.lo("wt"), "He's light, and bigger receivers push right through his jam."),
)
L["CB", "Speed"] = T(
    ["He has the speed to carry receivers vertically and recover when he's beat."],
    ["He doesn't have the speed to run with vertical threats."],
    ["He has enough speed to stay with most receivers, not the true burners."],
    "Carries speed vertically", "Can't run with burners",
    (lambda x, t: GOOD(t) and x.forty, "He ran {forty} at the combine."),
)
L["CB", "Hips and change of direction"] = T(
    ["His hips are smooth: he opens and turns without losing a step.",
     "He changes direction instantly, which lets him stay with receivers on comebacks and outs."],
    ["His hips are stiff, and he loses a step every time he has to turn and run."],
    ["His hips are fine without being special."],
    "Smooth hips; instant transitions", "Stiff hips; loses a step turning",
)
L["CB", "Ball skills"] = T(
    ["He plays the ball like a receiver: tracking it, high-pointing it and finishing with interceptions."],
    ["He doesn't make plays on the ball; he loses at the catch point or drops the interceptions he gets."],
    ["He gets his hands on some balls without being a ballhawk."],
    "Plays the ball like a receiver", "Doesn't finish plays on the ball",
)
L["CB", "Instincts"] = T(
    ["Excellent instincts. He recognizes route combinations and jumps throws."],
    ["He bites on double moves and gets caught looking at the quarterback."],
    ["He reads route combinations reasonably well."],
    "Recognizes route combinations", "Bites on double moves",
)
L["CB", "Tackling"] = T(
    ["A physical tackler who supports the run and brings ball carriers down in the open field."],
    ["He's a poor tackler and avoids contact in run support."],
    ["He'll make the tackle when he has to."],
    "Physical in run support", "Avoids contact as a tackler",
)
L["S", "Range"] = T(
    ["He covers a lot of ground from the middle of the field and can play center field."],
    ["He doesn't have the range to play the deep middle."],
    ["He has enough range for a two-deep shell."],
    "Center-field range", "Can't play the deep middle",
    (lambda x, t: GOOD(t) and x.forty, "He ran {forty} at the combine."),
)
L["S", "Zone coverage"] = T(
    ["He reads the quarterback, breaks on the ball and rarely lets anything get over him."],
    ["He's late reading the quarterback and gives up big plays behind him."],
    ["He's sound in zone and keeps things in front of him."],
    "Nothing gets over his head", "Gives up big plays behind him",
)
L["S", "Man coverage"] = T(
    ["He can match up with slot receivers and tight ends in man coverage."],
    ["He can't cover slot receivers or tight ends one-on-one."],
    ["He can cover tight ends in man, not quick slot receivers."],
    "Can match slots and tight ends", "Can't cover in man",
)
L["S", "Ball skills"] = L["CB", "Ball skills"]
L["S", "Tackling"] = T(
    ["A reliable last line of defense; he takes good angles and wraps up."],
    ["He takes poor angles and misses tackles in space."],
    ["He makes the tackles he should."],
    "Reliable last line of defense", "Poor angles; misses in space",
)
L["S", "Hitting"] = T(
    ["An enforcer over the middle; receivers know where he is."],
    ["He doesn't deliver much of a blow."],
    ["He'll hit you, without being an enforcer."],
    "Enforcer over the middle", "No pop as a hitter",
)
L["S", "Run support"] = T(
    ["He comes downhill fast and plays like an extra linebacker in the box."],
    ["He's a reluctant run defender."],
    ["He fits the run when he has to."],
    "Plays like an extra linebacker", "Reluctant against the run",
    (lambda x, t: GOOD(t) and x.hi("wt"), "He has the build for box work."),
)
L["S", "Instincts"] = T(
    ["He reads plays quickly and puts himself in position to make them."],
    ["He gets caught by play-action and misdirection."],
    ["He's rarely fooled badly."],
    "Reads plays quickly", "Fooled by play-action",
)

# ---------------------------------------------------------------- SPECIALISTS
L["K", "Leg strength"] = T(
    ["He has a big leg: 55-yard field goals are in range and kickoffs end up in the end zone."],
    ["His range is limited; anything past 45 yards is a stretch."],
    ["He has normal range: makeable out to about 50."],
    "Big leg; 55-yard range", "Limited range",
)
L["P", "Leg strength"] = T(
    ["He has a big leg. His punts flip field position, with both distance and hang time."],
    ["His punts are short; he doesn't flip the field."],
    ["Average distance with decent hang time."],
    "Big leg; flips the field", "Short punts",
)
L["K", "Accuracy"] = T(
    ["He's consistent; he doesn't miss the ones he should make."],
    ["He's inconsistent and misses kicks he should make."],
    ["Reliable inside 40, less so beyond it."],
    "Doesn't miss makeable kicks", "Misses makeable kicks",
)
L["P", "Accuracy"] = T(
    ["He places punts well, pinning teams inside the 20 and avoiding touchbacks."],
    ["He struggles with placement and outkicks his coverage."],
    ["His placement is solid."],
    "Pins teams inside the 20", "Outkicks his coverage",
)
L["K", "Composure"] = T(
    ["He's ice in big moments, including late-game kicks."],
    ["Pressure gets to him; his misses come in big moments."],
    ["He's steady in most situations."],
    "Ice in big moments", "Misses in big moments",
)
L["P", "Composure"] = L["K", "Composure"]
L["LS", "Snapping"] = T(["His snaps are fast and accurate, every time."], ["His snaps are inconsistent."], ["His snaps are reliable."], "Fast, accurate snaps", "Inconsistent snaps")
L["LS", "Strength"] = T(["He's strong enough to handle protection after the snap."], ["He gets pushed around after the snap."], ["He holds up in protection."], "Holds up after the snap", "Pushed around after the snap")
L["LS", "Coverage"] = T(["He's an asset in punt coverage, getting downfield fast."], ["He doesn't add anything in coverage."], ["He gets downfield in coverage."], "Gets downfield in coverage", "No help in coverage")

LEAN_UP = ["The consistency isn't all the way there yet.", "It shows up on most snaps, not every one.", "He's close to a plus here; consistency is the last step."]

GROUP = {"QB": "QB", "HB": "HB", "FB": "FB", "WR": "WR", "TE": "TE", "OT": "OL", "IOL": "OL", "DE": "DL", "DT": "DL",
         "LB": "LB", "CB": "CB", "S": "S", "K": "K", "P": "P", "LS": "LS"}
CTX = {"OT": {"rushers": "speed rushers off the edge", "spot": "tackle"}, "IOL": {"rushers": "interior rushers", "spot": "guard"},
       "EDGE": {"blk": "tackles", "spot": "edge"}, "DT": {"blk": "guards and centers", "spot": "interior"}}

ARCH = {
    "QB Strong Arm": "a big-armed passer who wants to push the ball downfield", "QB Field General": "a cerebral distributor who wins from the pocket with timing and decisions",
    "QB Scrambler": "a dual-threat quarterback whose legs are part of the game plan", "QB Improviser": "a playmaker at his best when the play breaks down",
    "HB Power Back": "a downhill runner who wants to get his shoulders square and run through people", "HB Elusive Back": "a slippery, make-you-miss runner who lives in space",
    "HB Receiving Back": "a third-down back who is as dangerous catching the ball as carrying it", "FB Utility": "a do-everything fullback who can block, catch and carry",
    "FB Blocking": "an old-school lead blocker", "WR Playmaker": "a playmaker who wants the ball in his hands", "WR Physical": "a big-bodied receiver who wins with strength",
    "WR Deep Threat": "a vertical threat who takes the top off a defense", "WR Slot": "a quick, savvy slot receiver who works the middle of the field",
    "TE Possession": "a reliable, chain-moving tight end", "TE Vertical Threat": "a move tight end who stretches the seam", "TE Blocking": "an in-line tight end who does the dirty work",
    "OT Agile": "an athletic tackle who wins with his feet", "OT Power": "a big, powerful tackle who wins by moving people", "OT Pass Protector": "a pass-protection specialist with polished technique",
    "G Agile": "a mobile guard built for zone schemes and pulling", "G Power": "a mauler who wins in a phone booth", "G Pass Protector": "a technician who keeps the interior of the pocket clean",
    "C Agile": "a mobile center who can reach and climb", "C Power": "a powerful center who anchors the middle", "C Pass Protector": "a cerebral center who keeps the pocket clean",
    "DE Speed Rusher": "a speed rusher who wins around the edge", "DE Power Rusher": "a power rusher who collapses the pocket", "DE Run Stopper": "an edge-setter who controls the run game",
    "DT Nose Tackle": "a space-eating nose tackle", "DT Power Rusher": "an interior rusher who wins with power", "DT Speed Rusher": "a quick-twitch interior penetrator",
    "OLB Run Stopper": "a downhill linebacker who wins against the run", "OLB Pass Coverage": "a modern, coverage-capable linebacker", "MLB Run Stopper": "a thumping middle linebacker",
    "MLB Field General": "the quarterback of a defense, who wins with his mind", "MLB Pass Coverage": "a rangy middle linebacker who can cover",
    "CB Zone": "a zone corner who reads the quarterback and breaks on the ball", "CB Man to Man": "a man-to-man corner who can shadow receivers", "CB Slot": "a quick, feisty slot corner",
    "S Zone": "a center-field safety", "S Hybrid": "a versatile safety who can play deep, in the box or over the slot", "S Run Support": "a box safety who plays like a linebacker",
    "K/P Power": "a big-legged specialist", "K/P Accurate": "an accurate, consistent specialist", "LS Accurate": "a reliable long snapper", "LS Power": "a strong long snapper",
}
REGION = {"SEC": "Southeast", "Big Ten": "Midwest", "ACC": "Atlantic", "Big 12": "Southwest", "Independent": "National"}


def noun(name, fam):
    """The trait as the object of a sentence: "his release", "his ball skills"."""
    n = name.lower().replace("football iq", "football IQ")
    return {"after the catch": "what he does after the catch", "get-off": "his get-off", "range": "his range", "power": "his power",
            "hips and change of direction": "his hips"}.get(n, "his " + n)


def frame(x):
    tall, heavy = x.p("ht"), x.p("wt")
    if tall >= 70 and heavy <= 35:
        return "long, lean frame with room to add weight"
    if tall >= 70 and heavy >= 65:
        return "big, filled-out frame"
    if tall <= 30 and heavy >= 65:
        return "compact, thickly built frame"
    if tall <= 30 and heavy <= 35:
        return "small frame for the position"
    if heavy >= 70:
        return "heavy, sturdy frame"
    if tall >= 75:
        return "tall frame"
    return "prototypical frame for the position"


def _ints(n):
    return "no interceptions" if not n else f"{n} interception{'s' if n != 1 else ''}"


def production(p):
    if not p["career"]:
        return None
    s, f = p["career"][-1], p["fam"]
    y, g = s["year"], lambda k: s.get(k) or 0
    if f == "QB":
        pct = round(100 * g("cmp") / max(1, g("att")))
        out = f"In {y} he completed {g('cmp')} of {g('att')} passes ({pct}%) for {g('yds'):,} yards, {g('td')} touchdowns and {g('int')} interceptions"
        return out + (f", and ran for {g('ryds'):,} more" if g("ryds") >= 300 else "") + "."
    if f in ("HB", "FB"):
        if g("att") < 20:
            return f"He started {g('gs')} games in {y}, mostly as a blocker." if f == "FB" else None
        return f"In {y} he ran for {g('yds'):,} yards ({g('yds') / max(1, g('att')):.1f} a carry) and {g('td')} touchdowns, and caught {g('rec')} passes."
    if f in ("WR", "TE"):
        return f"He caught {g('rec')} passes for {g('yds'):,} yards and {g('td')} touchdowns in {y}."
    if f in ("OT", "IOL"):
        sk = f"allowed {g('sacks')} sack{'s' if g('sacks') != 1 else ''}" if g("sacks") else "didn't allow a sack"
        return f"He started {g('gs')} games in {y}, {sk} and was credited with {g('pancakes')} pancake blocks."
    if f in ("DE", "DT"):
        return f"In {y} he made {g('tkl')} tackles, {g('tfl'):g} for loss" + (f", with {g('sacks'):g} sack{'s' if g('sacks') != 1 else ''}." if g("sacks") else ".")
    if f == "LB":
        extra = [x for x in ([f"{g('sacks'):g} sack{'s' if g('sacks') != 1 else ''}"] if g("sacks") else []) + ([f"{g('int')} interception{'s' if g('int') != 1 else ''}"] if g("int") else [])]
        return f"In {y} he made {g('tkl')} tackles, {g('tfl'):g} for loss" + (f", with {' and '.join(extra)}" if extra else "") + "."
    if f == "CB":
        return f"In {y} he allowed {g('allowed')} completions on {g('targets')} targets, with {_ints(g('int'))} and {g('pd')} passes defended."
    if f == "S":
        return f"In {y} he made {g('tkl')} tackles with {_ints(g('int'))} and {g('pd')} passes defended."
    if f == "K":
        return f"He made {g('fgm')} of {g('fga')} field goals in {y}, with a long of {g('long')}."
    if f == "P":
        return f"He averaged {g('avg'):.1f} yards on {g('punts')} punts in {y}, with {g('in20')} inside the 20."
    if f == "LS":
        return f"He handled {g('snaps')} snaps in {y} with {g('bad')} bad snap{'s' if g('bad') != 1 else ''}."
    return None


def _tot(p, k):
    return sum((s.get(k) or 0) for s in p["career"])


def _last(p, k):
    return (p["career"][-1].get(k) or 0) if p["career"] else 0


def _pl(n, word):
    return f"{n:g} {word}{'' if n == 1 else 's'}"


def proof(grp, name, p, t):
    """A line of college production that backs up the verdict (only when the numbers agree with it)."""
    if not p["career"]:
        return None
    y = p["career"][-1]["year"]
    L_, T_ = lambda k: _last(p, k), lambda k: _tot(p, k)  # noqa: E731
    k = (grp, name)
    if k == ("QB", "Football IQ"):
        if t >= 3 and L_("int") <= 8:
            return f"The numbers back it up: {L_('td')} touchdowns against {L_('int')} interceptions in {y}."
        if t <= 1 and L_("int") >= 10:
            return f"He threw {L_('int')} interceptions in {y}, and most came from staring down the first read."
    if k == ("QB", "Deep ball") and L_("att"):
        ypa = L_("yds") / L_("att")
        if t >= 3 and ypa >= 8.5:
            return f"He averaged {ypa:.1f} yards an attempt in {y}, and the deep ball is why."
        if t <= 1 and ypa < 7:
            return f"He averaged just {ypa:.1f} yards an attempt in {y}."
    if k == ("QB", "Mobility"):
        if t >= 3 and L_("ryds") >= 400:
            return f"He ran for {L_('ryds'):,} yards and {_pl(L_('rtd'), 'touchdown')} in {y}."
    if k == ("HB", "Ball security"):
        if t <= 1 and T_("fum") >= 4:
            return f"He fumbled {T_('fum')} times in college."
        if t >= 3 and T_("att") >= 150 and T_("fum") <= 1:
            return f"{'One fumble' if T_('fum') == 1 else 'No fumbles'} on {T_('att')} college carries."
    if k in (("HB", "Burst"), ("HB", "Elusiveness")) and t >= 3 and L_("long") >= 50:
        return f"His long run in {y} went {L_('long')} yards."
    if k == ("HB", "Receiving") and t >= 3 and T_("rec") >= 40:
        return f"He caught {T_('rec')} passes in college."
    if k in (("WR", "Hands"), ("TE", "Hands")) and L_("rec") >= 15:
        if t >= 3 and L_("drops") <= 2:
            return f"{'One drop' if L_('drops') == 1 else 'No drops' if not L_('drops') else _pl(L_('drops'), 'drop')} on {L_('rec')} catches in {y}."
        if t <= 1 and L_("drops") >= 6:
            return f"He was charged with {L_('drops')} drops in {y}."
    if k in (("WR", "Deep routes"), ("WR", "Long speed")) and L_("rec") >= 20:
        ypc = L_("yds") / L_("rec")
        if t >= 3 and ypc >= 16:
            return f"He averaged {ypc:.1f} yards a catch in {y}."
        if t <= 1 and ypc < 11.5:
            return f"He averaged {ypc:.1f} yards a catch in {y}, which says it all."
    if k == ("OL", "Pass sets") and L_("gs") >= 6:
        if t >= 3 and L_("sacks") <= 1:
            return f"He gave up {'one sack' if L_('sacks') == 1 else 'no sacks'} in {L_('gs')} starts in {y}."
        if t <= 1 and L_("sacks") >= 4:
            return f"He gave up {L_('sacks')} sacks and {L_('pressures')} pressures in {y}."
    if k == ("OL", "Drive power") and t >= 3 and L_("pancakes") >= 25:
        return f"He was credited with {L_('pancakes')} pancake blocks in {y}."
    if k in (("DL", "Finesse rush"), ("DL", "Power rush"), ("DL", "Bend and speed")) and t >= 3 and L_("sacks") >= 7:
        return f"{_pl(L_('sacks'), 'sack')} and {_pl(L_('qbh'), 'quarterback hit')} in {y}."
    if k == ("DL", "Tackling") and t >= 3 and L_("tfl") >= 10:
        return f"{L_('tfl'):g} tackles for loss in {y}."
    if k == ("LB", "Tackling") and t >= 3 and L_("tkl") >= 90:
        return f"He made {L_('tkl')} tackles in {y}."
    if k == ("LB", "Blitzing") and t >= 3 and L_("sacks") >= 4:
        return f"He got home for {_pl(L_('sacks'), 'sack')} in {y}."
    if k == ("CB", "Man coverage") and L_("targets") >= 25:
        pct = 100 * L_("allowed") / L_("targets")
        if t >= 3 and pct <= 52:
            return f"Quarterbacks completed {L_('allowed')} of {L_('targets')} throws his way in {y} ({pct:.0f}%)."
        if t <= 1 and pct >= 62:
            return f"Quarterbacks completed {pct:.0f}% of their throws at him in {y}."
    if k in (("CB", "Ball skills"), ("S", "Ball skills")):
        if t >= 3 and T_("int") >= 6:
            return f"{T_('int')} interceptions and {T_('pd')} passes defended in college."
        if t <= 1 and T_("int") <= 1 and len(p["career"]) >= 2:
            return f"{'One interception' if T_('int') == 1 else 'No interceptions'} in his college career."
    if k == ("S", "Tackling") and t >= 3 and L_("tkl") >= 75:
        return f"He made {L_('tkl')} tackles in {y}."
    if k == ("K", "Accuracy") and L_("fga") >= 10:
        pct = 100 * L_("fgm") / L_("fga")
        if (t >= 3 and pct >= 85) or (t <= 1 and pct < 75):
            return f"{L_('fgm')} of {L_('fga')} on field goals in {y}."
    if k == ("K", "Leg strength") and t >= 3 and L_("long") >= 52:
        return f"His long in {y} was {L_('long')} yards."
    if k == ("P", "Leg strength") and L_("punts") and ((t >= 3 and L_("avg") >= 45) or (t <= 1 and L_("avg") < 41)):
        return f"He averaged {L_('avg'):.1f} yards a punt in {y}."
    return None


def write(p, row, pool, traits, base, forty_pct, rank_in_pos, n_pos):
    """traits: [(name, tier 0-4, value)] in the class file's order. Returns the report as plain text pieces."""
    x, r = Rat(row, pool, p), rng(p["id"], "report")
    grp = GROUP.get(p["fam"], p["fam"])
    ctx = {"arm": x.arm, "hand": x.hand, "forty": f"{x.forty:.2f}" if x.forty else "", **CTX.get(p["posLabel"], {"rushers": "rushers", "blk": "blockers", "spot": "spot"})}
    ctx.setdefault("rushers", "rushers"), ctx.setdefault("blk", "blockers")
    ctx["Rushers"] = ctx["rushers"][:1].upper() + ctx["rushers"][1:]
    last = p["last"]

    out, strong, weak = [], [], []
    for name, t, v in traits:
        spec = L.get((grp, name))
        if not spec:
            continue
        # a middling trait still leans one way: the good version with a caveat, or the plain middle with its catch
        lean = "up" if t == 2 and v >= 60 else "down" if t == 2 and v < 50 else None
        if lean == "up":
            c0 = r.choice(spec.hi)
            core = r.choice(["At his best, ", "On his good snaps, "]) + c0[0].lower() + c0[1:] + " " + r.choice(LEAN_UP)
        else:
            core = r.choice(spec.hi if t >= 3 else spec.mid if t == 2 else spec.lo)
        tq = 3 if lean == "up" else 1 if lean == "down" else t
        qs = [txt for cond, txt in spec.q if cond(x, tq)] if (t != 2 or lean) else []
        keep = 1 if t == 2 else 2
        if len(qs) > keep:
            pick = set(r.sample(range(len(qs)), keep))
            qs = [q for i, q in enumerate(qs) if i in pick]
        lead = ""
        best = rank_in_pos.get(name)
        if t == 4 and best == 1:
            lead = r.choice(["The best in this class at the position. ", "Nobody at his position in this class does it better. "])
        elif t == 4 and best and best <= 3:
            lead = "Top three at the position in this class. "
        tail = ""
        if t == 0:
            tail = " " + r.choice(["Right now it's a liability, and it'll be tested early.", "Until it improves, it's the first thing an opponent will attack."])
        pf = proof(grp, name, p, t)
        text = (lead + core + (" " + " ".join(qs) if qs else "") + tail).format(**ctx) + (" " + pf if pf else "")
        out.append({"n": name, "text": text})
        if t >= 3:
            strong.append((v, name, spec))
        if t <= 1:
            weak.append((v, name, spec))
    strong.sort(key=lambda s: -s[0])
    weak.sort(key=lambda s: s[0])

    # positives / negatives: the trait bullets first, then what the measurables and tags add
    pos = [s[2].pb for s in strong[:4]]
    neg = [w[2].nb for w in weak[:3]]
    c = p.get("combine") or {}
    if forty_pct is not None and forty_pct >= 85 and grp not in ("K", "P", "LS"):
        pos.append(f"{c['forty']:.2f} speed in the 40, and it plays that fast")
    if forty_pct is not None and forty_pct <= 12 and grp not in ("K", "P", "LS", "OL"):
        neg.append(f"Timed speed ({c['forty']:.2f}) is near the bottom of the position group")
    if x.arm >= 34.5 and grp in ("OL", "DL", "CB"):
        pos.append(f"Long arms ({x.arm}-inch)")
    if "undersized" in p["tags"]:
        neg.append("Undersized for the position")
    if "injury" in p["tags"]:
        neg.append("Medical history needs a recheck")
    if "older" in p["tags"]:
        neg.append(f"Older prospect ({p['age']}); limited growth left")
    if "young" in p["tags"]:
        pos.append(f"Young for the class ({p['age']}); still growing into his game")
    if "motor" in p["tags"]:
        pos.append("Motor never stops")
    if not neg:
        lowest = min(traits, key=lambda z: z[2])
        neg.append(f"{lowest[0]} is solid, not a weapon yet")
    if len(pos) < 3:                                  # a good-not-great trait still goes on the list, below the real strengths
        for v_, name, t_ in sorted(((v_, n_, t_) for n_, t_, v_ in traits if t_ == 2 and v_ >= 60), reverse=True)[:3 - len(pos)]:
            pos.append(L[(grp, name)].pb + " (most snaps)")
    if not pos:
        hi_ = max(traits, key=lambda z: z[2])
        pos.append(f"{hi_[0]} is the most reliable part of his game")

    # summary: who he is, what he did, what wins, what worries, how he tested, where he fits
    arch = ARCH.get(p["arch"], f"a {p['arch'].lower()}")
    tier_of = {n: t for n, t, _ in traits}
    if p["arch"] in ("QB Scrambler", "QB Improviser") and tier_of.get("Mobility", 3) < 3:
        arch = "a quarterback billed as a runner who does more of his damage from the pocket"
    s = [f"{p['name']}, out of {p['school']}, is {arch}. At {p['htText']}, {p['wt']} pounds, he has a {frame(x)}."]
    prod = production(p)
    if prod:
        s.append(prod)
    if len(strong) >= 2:
        s.append(f"The calling cards are {noun(strong[0][1], p['fam'])} and {noun(strong[1][1], p['fam'])}.")
    elif strong:
        s.append(f"The calling card is {noun(strong[0][1], p['fam'])}.")
    else:
        top = max(traits, key=lambda z: z[2])[0]
        s.append(f"There's no single calling card yet; {noun(top, p['fam'])} is the most dependable part of his game.")
    if weak:
        w = weak[0]
        sev = "a real problem that will be tested right away" if w[0] < 32 else "something he has to clean up to be a full-time starter"
        s.append(f"The concern is {noun(w[1], p['fam'])}, and it's {sev}.")
    else:
        s.append("There's no glaring hole; the question is whether one trait becomes a true weapon.")
    if forty_pct is not None and grp not in ("K", "P", "LS"):
        if forty_pct >= 80:
            s.append(f"He tested like he plays: {c['forty']:.2f} in the 40" + (f" with a {c['vert']}-inch vertical." if c.get("vert") else "."))
        elif forty_pct <= 20:
            s.append(f"He isn't a great athlete by the numbers ({c['forty']:.2f} in the 40), so he has to win with technique.")
    scheme = next((n for n, w in base["schemes"] if w == "Ideal"), None)
    if scheme and "run" in scheme.lower() and grp == "QB" and tier_of.get("Mobility", 3) < 3:
        scheme = next((n for n, w in base["schemes"] if w == "Works"), None)
    role = base["roles"]["y1"][0].lower() + base["roles"]["y1"][1:]
    s.append(f"Year one: {role}." + (f" Best scheme fit: {scheme}." if scheme else ""))

    if strong and weak:
        bottom = f"{base['board']}. {noun(strong[0][1], p['fam'])[0].upper() + noun(strong[0][1], p['fam'])[1:]} gets him on the field early; how far he goes depends on {noun(weak[0][1], p['fam'])}."
    elif strong:
        bottom = f"{base['board']}. {noun(strong[0][1], p['fam'])[0].upper() + noun(strong[0][1], p['fam'])[1:]} translates right away, and nothing in his game should keep him off the field."
    elif weak:
        bottom = f"{base['board']}. He has to fix {noun(weak[0][1], p['fam'])} to stick."
    else:
        bottom = f"{base['board']}. A steady, low-ceiling player who does nothing to hurt you."
    if p.get("ceil") and not base["longshot"]:
        bottom += f" Ceiling comparison: {p['ceil'][0]}."
    return {"summary": " ".join(s), "positives": pos[:5], "negatives": neg[:4], "traits": out, "bottom": bottom,
            "region": REGION.get(p["conf"], "National")}


# ---------------------------------------------------------------- depth pass: fuller middle grades and more qualifiers
def _more(key, mid=None, *q):
    spec = L[key]
    if mid:
        spec.mid = mid
    spec.q = tuple(spec.q) + q


_more(("CB", "Man coverage"), None,
      (lambda x, t: GOOD(t) and x.hi("Press"), "He's at his best when he can get his hands on a receiver at the line and ride him through the route."),
      (lambda x, t: BAD(t) and x.hi("ZoneCoverage"), "He's far more comfortable with his eyes on the quarterback; asking him to turn and run with a receiver takes away what he does well."),
      (lambda x, t: BAD(t) and x.lo("Agility", 35), "The issue is transitions: he's a beat slow getting out of his backpedal, and that's where the separation comes from."))
_more(("CB", "Zone coverage"), ["He's sound in zone and keeps the ball in front of him. He passes off routes correctly, though he isn't baiting quarterbacks into throws yet."],
      (lambda x, t: GOOD(t) and x.hi("PlayRecognition"), "He reads the quarterback's shoulders and drops off his man to rob the throw."),
      (lambda x, t: BAD(t) and x.hi("ManCoverage"), "He's a man corner playing zone; he wants to carry receivers instead of reading the play, and he gets caught between."))
_more(("CB", "Press"), ["He can press, but his jam isn't consistent. When he lands it, he wins; when he whiffs, he's flipping his hips and chasing."],
      (lambda x, t: GOOD(t) and x.ht >= 73, "His length is a weapon at the line; receivers can't get around his reach."),
      (lambda x, t: BAD(t) and x.hi("ZoneCoverage"), "He's better off playing off and reading the quarterback than walking up and challenging."))
_more(("CB", "Speed"), ["He has enough speed to stay with most receivers on vertical routes. The true burners will get a step on him if he isn't in phase at the top."],
      (lambda x, t: BAD(t) and x.hi("Press"), "He can make up for it by disrupting the release, so receivers don't get a clean runway."),
      (lambda x, t: BAD(t) and x.hi("ZoneCoverage"), "A deep-third zone corner who keeps his cushion can hide it; a man-heavy team can't."))
_more(("CB", "Hips and change of direction"), ["His hips are adequate. He's fine on vertical routes and in his backpedal, but quick receivers win on comebacks and hitches when he has to stop and drive."],
      (lambda x, t: GOOD(t) and x.ht <= 70, "That suddenness makes him a natural in the slot, where everything happens fast."),
      (lambda x, t: BAD(t) and x.ht >= 73, "Like a lot of tall corners, he's long through the hips and gets out of his breaks slowly."))
_more(("CB", "Ball skills"), ["He gets his hands on balls without being a ballhawk. He'll break up the throw, but the interceptions he should have end up on the ground."],
      (lambda x, t: GOOD(t) and x.hi("Jumping"), "He wins at the catch point with timing and leaping ability, not just positioning."),
      (lambda x, t: BAD(t) and x.hi("ManCoverage"), "He's in position often enough; he just doesn't turn and find the ball, so he gets flagged or beaten at the last second."))
_more(("CB", "Instincts"), ["He reads route combinations reasonably well but rarely jumps one. He plays what he sees rather than what he expects."],
      (lambda x, t: GOOD(t) and x.hi("ZoneCoverage"), "Pair that with his zone eyes and he's a quarterback's worst read on third down."),
      (lambda x, t: BAD(t) and x.hi("Speed"), "His speed bails him out of some of the mistakes now; it won't at the next level."))
_more(("CB", "Tackling"), ["He'll make the tackle when he has to. He isn't looking for contact in run support, but he wraps up when he gets there."],
      (lambda x, t: GOOD(t) and x.hi("HitPower"), "He arrives with some pop; receivers think twice catching it in front of him."),
      (lambda x, t: BAD(t) and x.lo("wt"), "He's slight, and bigger backs run through him on the perimeter."))
_more(("S", "Range"), ["He has enough range for a two-deep shell, but he isn't the single-high safety who erases mistakes from hash to sideline."],
      (lambda x, t: GOOD(t) and x.hi("PlayRecognition"), "It plays even bigger because he reads the quarterback early and gets a head start."),
      (lambda x, t: BAD(t) and x.hi("Tackle"), "He's a box player who should be kept near the line of scrimmage."))
_more(("S", "Zone coverage"), ["He's sound in zone and keeps things in front of him, without baiting quarterbacks into bad throws."],
      (lambda x, t: GOOD(t) and x.hi("Speed"), "Add his speed and he can rotate from the box to the deep half at the snap without being late."))
_more(("S", "Man coverage"), ["He can cover tight ends in man, but quicker slot receivers get away from him at the top of routes."],
      (lambda x, t: GOOD(t) and x.hi("wt"), "He has the size to match up with big tight ends, too."),
      (lambda x, t: BAD(t) and x.hi("ZoneCoverage"), "He's a zone safety; keep his eyes on the quarterback."))
_more(("S", "Tackling"), ["He makes the tackles he should, though his angles in space can get him in trouble against shifty runners."],
      (lambda x, t: GOOD(t) and x.hi("Pursuit"), "He takes great pursuit angles and rarely gives up the extra yards."),
      (lambda x, t: BAD(t) and x.hi("HitPower"), "He's hunting the highlight hit instead of wrapping up."))
_more(("S", "Hitting"), ["He'll hit you, without being an enforcer. He delivers a solid blow but doesn't change how receivers play the middle of the field."],
      (lambda x, t: GOOD(t) and x.lo("Tackle", 40), "The downside is that he goes for the big hit instead of wrapping up."))
_more(("S", "Run support"), ["He fits the run when he has to, but he plays it from depth and makes tackles after the gain rather than at the line."],
      (lambda x, t: GOOD(t) and x.hi("BlockShedding"), "He can take on a pulling guard and still make the tackle."),
      (lambda x, t: BAD(t) and x.lo("wt"), "He's light for box work and gets caught on blocks."))
_more(("S", "Instincts"), ["He's rarely fooled badly, though play-action will hold him for a beat."],
      (lambda x, t: GOOD(t) and x.hi("ZoneCoverage"), "He's the kind of safety who knows where the ball is going before the quarterback lets it go."))
_more(("LB", "Range"), None,
      (lambda x, t: GOOD(t) and x.lo("wt", 35), "He's on the light side, which helps him run but means he'd rather beat blockers to the spot than take them on."))
_more(("LB", "Tackling"), ["He's a dependable tackler on the plays in front of him. In space against backs with moves, he can overrun the play."],
      (lambda x, t: GOOD(t) and x.hi("Pursuit"), "He doesn't let ball carriers escape; once he's in pursuit, the play ends."),
      (lambda x, t: BAD(t) and x.hi("HitPower"), "He's always going for the knockout blow, and runners bounce off him."))
_more(("LB", "Hitting"), ["He delivers a solid blow without being an intimidator."])
_more(("LB", "Shedding blocks"), None,
      (lambda x, t: GOOD(t) and x.hi("Strength"), "He's strong enough to stack an offensive guard and still make the tackle."),
      (lambda x, t: BAD(t) and x.hi("Speed"), "He's a run-around guy who wins with speed rather than taking on blocks."))
_more(("LB", "Man coverage"), None,
      (lambda x, t: GOOD(t) and x.hi("Speed"), "He has the speed to carry a tight end down the seam."),
      (lambda x, t: BAD(t) and x.lo("Agility", 35), "He's stiff in his hips and loses a step when a back breaks to the flat."))
_more(("LB", "Zone coverage"), ["He gets to his zone and keeps things in front of him, though he doesn't break on the ball with much anticipation."],
      (lambda x, t: GOOD(t) and x.hi("PlayRecognition"), "He reads the quarterback's eyes and takes away the throwing window."),
      (lambda x, t: BAD(t) and x.hi("Tackle"), "He's a downhill player who should be on the field for early downs and off it on third down."))
_more(("LB", "Blitzing"), ["He can get home on a well-designed blitz, but he isn't a pass-rush threat on his own."],
      (lambda x, t: BAD(t) and x.hi("ZoneCoverage"), "He's more valuable dropping into coverage than rushing anyway."))
_more(("DL", "Get-off"), None,
      (lambda x, t: BAD(t) and x.hi("Strength"), "He's a power player who has to win with his hands after the snap, not before it."))
_more(("DL", "Bend and speed"), None,
      (lambda x, t: GOOD(t) and x.hi("FinesseMoves"), "His bend and his hands work together: he dips and rips in one motion."))
_more(("DL", "Block shedding"), None,
      (lambda x, t: GOOD(t) and x.arm >= 34, "Long arms ({arm}-inch) let him keep blockers off his body and find the ball."))
_more(("DL", "Tackling"), ["He finishes most of the plays he gets to, though quick backs can slip him in the backfield."],
      (lambda x, t: GOOD(t) and x.hi("HitPower"), "He hits hard enough to jar the ball loose."))
_more(("DL", "Pursuit"), None,
      (lambda x, t: BAD(t) and x.hi("wt", 70), "He's a big man built to hold the point, not to run down plays."))
_more(("DL", "Instincts"), ["He reads the basic run game fine, but misdirection and screens still get him."],
      (lambda x, t: GOOD(t) and x.pos == "DT", "That's rare for an interior lineman; he feels the down blocks before the guard gets to him."))
_more(("TE", "Hands"), ["Dependable hands on the throws he should catch. Contested throws in traffic over the middle are less of a sure thing."],
      (lambda x, t: BAD(t) and x.hi("RunBlock"), "He's a blocker first who's learning to be a receiver."))
_more(("TE", "Contested catches"), ["He wins some contested catches with his size, without being a true jump-ball option."],
      (lambda x, t: BAD(t) and x.ht >= 77, "For a big man, he doesn't box out defenders or attack the ball in the air."))
_more(("TE", "Release"), ["He gets into his route fine unless someone gets a good jam on him; a physical linebacker can knock him off his landmark."],
      (lambda x, t: GOOD(t) and x.hi("Strength"), "He's strong enough to swat off a jam and stay on his line."))
_more(("TE", "Pass protection"), ["He can chip and help, but leaving him alone on a defensive end is a risk."],
      (lambda x, t: GOOD(t) and x.hi("Strength"), "He sits down against the bull rush like an offensive tackle."))
_more(("TE", "Speed"), ["He has enough speed to get down the seam against linebackers, but safeties can stay with him."])
_more(("TE", "Football IQ"), ["He knows his assignments and doesn't hurt you mentally, without adding much beyond them."])
_more(("OL", "Run blocking"), ["A functional run blocker who gets in the way more than he moves people. He'll win his share, but the run game won't be built to his side."])
_more(("OL", "Drive power"), ["He gets some push without dominating; he moves smaller defenders, but stalemates against big ones."])
_more(("OL", "Reach and pull"), ["He can execute pulls and reaches, but he isn't an asset in space. Moving targets give him trouble."])
_more(("WR", "Hands"), ["Reliable on routine throws, with the occasional concentration drop when he's thinking about running before the catch."])
_more(("WR", "After the catch"), ["Picks up a few extra yards after the catch, without being someone you design screens for. He falls forward more than he makes people miss."])
_more(("HB", "Ball security"), ["Generally secure, with a couple of careless fumbles that came from fighting for extra yards."],
      (lambda x, t: GOOD(t) and x.hi("Trucking"), "Impressive for a physical runner who takes on contact as often as he does."))
