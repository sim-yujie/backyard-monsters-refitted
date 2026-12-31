/**
 * THE MONSTER STORIES: the one place to edit them.
 *
 * Shown under Story in the Monster Locker (surface) and the Strongbox
 * (Inferno), once the player has unlocked the monster (`LockerTab.ts`).
 *
 * To change a story, edit the text between its quotes and save; nothing else
 * needs to change. Keep each one 50 to 90 words with no em dash, and write a
 * double quote inside a story as \" (`monsterStories.test.ts` checks the
 * length and the dash, never the wording). Slimeattikus Mini (C18) has none.
 */

/** By monster id, one text each. */
export const MONSTER_STORIES: Readonly<Record<string, string>> = {
  // ── Surface: the Monster Locker ──

  // Pokey
  C1: "Farmers in the hills learned to count their cows twice at dusk. A pack of Pokeys moves through tall grass like a wind you cannot feel, and the first sign is a field gone silent. Five minutes later there is nothing left but a cowbell lying in the dirt. One Pokey is a nuisance. Twenty Pokeys are a famine with teeth.",

  // Octo-ooze
  C2: "A garrison once fired on a single Octo-ooze from sunset until dawn. Every shot went in with a wet slap, and not one came out. By morning the gunners had nothing left to fire, and the thing at the gate had only grown slower and heavier. Then they saw what had been walking behind it all night. An Octo-ooze does not need to win the fight. It only needs you to keep looking at it.",

  // Bolt
  C3: "Lookouts are taught to shout when they see a Bolt. Most of them never finish the word. There is a flash between two hills, a smell of burnt air, and then the sound of teeth going through the wall of a silo. By the time the towers turn, it is already eating somewhere else. The rest of the army arrives later, and usually finds the pantry empty.",

  // Fink
  C4: "Deep in the Amazon there is a stretch of forest where no bird sings. Explorers who went in covered themselves in mud, walked in rivers and burned their own clothes to hide their scent. Fink found them anyway. It tastes fear on the air the way others smell smoke, and it follows that taste straight to the heart. Its claws have never needed a second try to find the same spot.",

  // Eye-ra
  C5: "Nobody knows who mixed the first Eye-ra, because the laboratory is now a very wide hole. Something in its blood hates a wall. The closer it gets to stone, the hotter it burns, until the wall and the Eye-ra are both gone. Old masons can tell when one is coming, for the mortar grows warm under their hands. Then they put down their tools and run, and they do not look back.",

  // Ichi
  C6: "Climbers on Mount Fuji once found a figure sitting at the peak, buried in snow to the shoulders. They thought it was a statue until it opened its eyes. Ichi had sat through a hundred winters of ice and lightning to learn one lesson: pain can be given back. Towers have fired on it all day and fallen before it did. It came down the mountain only because the storms no longer hurt.",

  // Bandito
  C7: "No one has ever seen a Bandito arrive. Guards only find the empty post, the broken lock, and a single clean hole through whatever stood in the way. Its shell has turned back swords, arrows and one very surprised cannonball, and it never wastes a strike it does not need. Bounty hunters in the badlands say it once went on a rampage on a whole town, and finished before mid-day.",

  // Fang
  C8: "A Fang bites once, and then it waits. The wound is small, and brave men have laughed at it. By nightfall the laughing stops, because the venom has turned everything it touched to liquid, and it is still spreading. Healers in the marshes have tried every herb they know, and none has ever worked. They say a Fang never chases what it has bitten. It simply follows, slowly, until its dinner lies down.",

  // Brain
  C9: "Every vault has a weakness, and Brain has usually worked it out before the door is built. He does not roar and he does not rush. He sits in the dark above a town, counting its silos, while his great bare mind throbs like a second heart. When the guards wake, the locks are still shut and the gold is gone. The only thing he ever leaves behind is the feeling of being watched.",

  // Crabatron
  C10: "Crabatron's shell is as hard as an anvil, and its pincers are harder. A rich town once built nine towers along its beach to keep it out. On the first night it walked up out of the sea. The towers fired until they glowed, and the shots bounced off its shell like rain. Crabatron closed one pincer around the first tower and squeezed until it snapped. By sunrise it had done the same to all nine.",

  // Project X
  C11: "The army wanted a monster that hated towers, so its scientists made one in a secret laboratory. Project X learned quickly. The trouble was that the laboratory had guard towers too. It pulled down all four of them on its first night, then walked off into the desert. The army still says the experiment never happened. It has also stopped putting towers around its laboratories.",

  // D.A.V.E.
  C12: "D.A.V.E. does exactly what its master says, and nothing else. Its first master pointed at an enemy base and said, \"Destroy that.\" D.A.V.E. destroyed the towers, then the walls, then the houses. Nobody had told it when to stop, so it kept going until there was only a flat black field. Then it walked home, stood in the yard, and waited for its next order.",

  // Wormzer
  C13: "You do not see a Wormzer coming. You feel it. First the cups rattle on the shelf, then the dog runs away, and then the floor starts to rise. Wormzer swims through soil the way a fish swims through water, so walls and gates mean nothing to him. One captain spent ten years building the strongest fort on the coast. Wormzer came up in the middle of it, and everything near the hole flew into the air.",

  // Teratorn
  C14: "The people of the canyon built their village at the top of a cliff, where no monster could climb. They forgot that some monsters fly. Teratorn circled the village once, took a deep breath, and set every roof on fire in a single pass. By the time the archers had found their arrows, it was gone. The new village has stone roofs, and somebody is always looking up.",

  // Zafreeti
  C15: "An army once lay beaten in the Sahara, too badly hurt to march another step. That night a Zafreeti rose out of the sand and floated from one soldier to the next. Every wound it passed closed up. In the morning the enemy came back to count the dead, and found the whole army standing there, waiting for them. Zafreeti has been welcome in every army since.",

  // Vorg
  C16: "Vorg come from giant hives deep inside the asteroid belt, and they love a prank. Their favorite one is simple. A tower fires at a monster all day, until one more shot will finish it. Then a Vorg flies down and heals it, and the gunners have to start all over again. The Vorg thinks this is very funny. The gunners do not. Monsters who march with a Vorg live a long time, so nobody has asked it to stop.",

  // Slimeattikus
  C17: "A hunter in the Bangweulu Swamps once met a Slimeattikus and cut it in two with his sword. That was his first mistake, because now there were several small ones, and all of them were angry. Then he saw that the slime had melted his sword. He threw away the handle and ran for his life. By the time he reached his village, he had no boots left either.",

  // Rezghul
  C19: "A general won a great battle and held a feast that same evening. While his soldiers ate, Rezghul walked alone across the battlefield and stopped beside each fallen monster. One by one, they got up. The general heard a noise, looked out of his tent, and saw the army he had just beaten coming back for more. He had won the first battle. Nobody had told him there would be two.",

  // ── Inferno: the Strongbox ──

  // Spurtz
  IC1: "Spurtz are born when a magma pit belches, spat out glowing and already angry. They have never learned to tell a wall from a tower from a friend, so they charge all three. Old Inferno miners say a Spurtz has never once walked around anything. You never need to find a Spurtz: just stand still, and it will find you.",

  // Zagnoid
  IC2: "The deepest caves of Inferno are full of yellow smoke, and nobody can see through it. Zagnoid was born there, so it finds everything with its nose. The smell it likes best is a tower: hot metal, oil and gunpowder. One town painted its towers black to hide them in the dark. Zagnoid walked straight up to the first one, sniffed it, and knocked it down.",

  // Malphus
  IC3: "Malphus always looks as if it is planning something, and it always is. A farmer in Inferno once built a wall around his harvesters and sat down to guard the gate. Malphus did not use the gate. It jumped over the wall on the other side, broke every harvester, and jumped out again. The farmer stayed at his gate until morning, very proud that nobody had got past him.",

  // Valgos
  IC4: "The first fortress in Inferno had iron walls so thick that a cart could drive along the top. Its owner said that nothing alive could get through them. Valgos was not trying to get through. It was hungry. It bit off a piece of the wall, chewed, swallowed, and took another bite. By evening there was a hole wide enough for an army, and Valgos was looking around for dessert.",

  // Balthazar
  IC5: "Miners in Inferno never let their lamps go out, because Balthazar hunts in the dark. It hangs from the roof of a cave with its wings folded and waits for the light to fade. Then it drops. One crew put out their lamps to save a little oil. They heard one flap of wings, and when they lit the lamps again, there was one miner fewer. Nobody saves oil any more.",

  // Grokus
  IC6: "Grokus is so slow that a guard once saw it coming at breakfast and finished his meal first. Then he shot at it all morning, and it kept walking. At noon it reached the Resource Pods, wrapped its tentacles around them, and sucked them dry one by one. Then it turned around and went home, just as slowly. The guard had all afternoon to think of an excuse.",

  // Sabnox
  IC7: "One town in Inferno was built beside a river of magma, because no enemy could ever cross it. Sabnox did not need to cross it. Its skin does not burn, so it swam up the river like a fish, stopped in front of the town, and spat fire at the towers from there. When the last tower had melted, it dived back under. The town is now looking for a new place to live.",

  // King Wormzer
  IC8: "Long ago, one Wormzer kept digging down after all the others had turned back. He dug until he came out in Inferno. The heat baked his skin into armor, and years of fighting made him big, ugly and mean. One day he dug his way back up to visit his cousins. They took one look at him and made him their king. Nobody wanted to be the one to say no.",

  // Gobbard
  IC9: "Gobbard lives at the bottom of the Cinder Pit, beside a lake of magma. It is soft and slow, so it has learned to fight from far away. It takes a big gulp from the lake, puffs up its throat, and spits the magma high over the enemy's wall. The people inside never see who did it. They only hear a loud gulp, and then something very hot lands on the roof.",
};

/** The monster's story, or null for one with none. */
export const monsterStory = (id: string): string | null => MONSTER_STORIES[id] ?? null;
