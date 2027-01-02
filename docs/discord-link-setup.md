# Setting up "Connect Discord"

About 15 minutes. Do it on a computer, signed in to Discord as the server's owner.

Players tap **Connect Discord** in the game, approve on Discord's own page, join your server and get 100 Shiny once. Until you finish step 6 no player sees anything.

**Never paste a key into a chat, an email or a picture. Not to Claude either.**

## 1. Make the application

Make a new one. Do not use the reader bot's: players see this name on Discord's page, and the reader bot should stay read-only.

1. Open <https://discord.com/developers/applications>.
2. Press **New Application**. Name it `Backyard Monsters Revamped`. Press **Create**.
3. On **General Information**, add the game's picture as the icon. Players see it.
4. Under **Privacy Policy URL**, put `https://play.bymrevamped.com/privacy`. Press **Save Changes**.
5. Open **Installation** on the left. Set **Install Link** to **None**. Press **Save Changes**.
6. Open **Bot** on the left. Switch **Public Bot** off. Leave every **Privileged Gateway Intent** off. Press **Save Changes**.

## 2. Add the return address

1. Open **OAuth2** on the left.
2. Under **Redirects**, press **Add Redirect** and paste exactly this, with no slash at the end:

   `https://play.bymrevamped.com/discord`

3. Press **Save Changes**.

## 3. Add its bot to your server

1. On **OAuth2**, copy the **Client ID**. It is not secret.
2. Take this address and put your Client ID in place of `CLIENT_ID`:

   `https://discord.com/oauth2/authorize?client_id=CLIENT_ID&scope=bot&permissions=1`

3. Open it in your browser. Pick your server. Press **Continue**, then **Authorize**.

It asks for one permission, **Create Invite**. Discord needs that to let it add players. It cannot write in your channels, until you allow it in one channel in step 7.

## 4. Get the two keys

Keep both in your password manager until step 5.

1. On **OAuth2**, under **Client Secret**, press **Reset Secret**, then **Copy**.
2. On **Bot**, press **Reset Token**, then **Copy**.

Also copy your server's number: on Discord, open **User Settings**, **Advanced**, switch **Developer Mode** on, right-click the server's picture and press **Copy Server ID**.

## 5. Put the keys on the game server

1. Open your own terminal, not the chat with Claude.
2. Type:

   ```
   cd ~/Coding/backyard-monsters-refitted
   bash server/deploy/set-discord-link-keys.sh
   ```

   Did you already test Connect Discord on this PC? Then add `--from-dev` at the end: it copies the same keys to the game server, and you can skip number 3.

3. Paste each thing it asks for and press Enter. The two keys stay invisible while you paste.
4. It ends with **Done**.

It also makes one more key by itself, which scrambles the Discord numbers the game keeps. Never change or delete it (`DISCORD_LINK_HASH_KEY`): every Discord account could then collect the Shiny again.

## 6. Switch it on

The keys count from the next release or server restart.

First check that the Privacy Policy with "Connect Discord" in it is live.

1. Open the dashboard: **Player support**, **Discord bot**. **Connect Discord** is at the bottom.
2. Press **On**.
3. Try it yourself with your own game account, on a computer and on a phone.

If something is wrong, the page says what:

| It says | Do this |
|---|---|
| Not set up: ... is empty | step 5, then a server restart |
| Discord refused the Client ID or Client Secret | step 4, step 5, then a server restart |
| Discord refused the sign-in | step 2: the address must match exactly |
| Discord refused the bot token | step 4, step 5, then a server restart |
| The bot could not add a player to the server | step 3 |

If Discord's own page says **Invalid OAuth2 redirect_uri**, do step 2 again.

## 7. Connecting with a code (optional)

On some phones Discord's page never brings the player back to the game. With this step the game shows them a code instead, and they enter it at our bot's post in your Discord server. Until you do it, players see no code.

It uses the same bot and needs no new key. Do steps 1 to 6 first. The game server must already run the version with this in it.

**Make the channel**

1. On Discord, press **+** next to a group of channels. Choose **Text**. Name it, for example, `connect-my-game`. Leave **Private Channel** off. Press **Create Channel**.
2. Right-click the channel, press **Edit Channel**, then **Permissions**, then **Advanced permissions**.
3. Choose **@everyone** and set:

   | Permission | Set to |
   |---|---|
   | View Channel | yes (green) |
   | Read Message History | yes (green). Without it, players do not see the post |
   | Send Messages | no (red) |
   | Create Public Threads, Create Private Threads | no (red) |
   | Add Reactions | no (red) |

4. Press **+** next to **Roles/Members**, choose the bot from step 1 (`Backyard Monsters Revamped`, not the reader bot) and set:

   | Permission | Set to |
   |---|---|
   | View Channel | yes (green) |
   | Send Messages | yes (green) |

   Nothing else. Do not give the bot these for the whole server.
5. Press **Save Changes**.

If new members of your server must first accept rules or pick a role before they see channels, check that this channel is among those they see.

**Put up the post**

1. Right-click the channel and press **Copy Channel ID**. (No such line? Switch on **Developer Mode**, see step 4.)
2. Open the dashboard: **More**, **Automatic helpers**, **Connect Discord**.
3. Paste it into **Channel ID for the post**. Press **Put up the post**, then **Yes, put it up**.

The game server then tells Discord where to send the codes, and the bot writes its post with the button **Connect my game**. Press it again at any time: the post is brought up to date, not written twice. With another channel's ID the post moves there.

If something is wrong, the page says what:

| It says | Do this |
|---|---|
| Discord has no channel with this ID | copy the **channel's** ID, not the server's or a message's |
| This channel is not in your Discord server | copy the ID in your own server |
| This is not a text channel | make a normal text channel, not a forum or voice channel |
| The bot cannot see this channel, or may not write | "Make the channel", number 4 |
| The bot token belongs to another application | step 4, step 5, then a server restart |
| Discord could not use our address | the new version is not live yet, or the server is restarting: try again in a minute |
| BASE_URL ... is missing | the game server's own address is not set on the server |

**Try it** with your own game account on a phone: **Join Our Discord**, **Connect with a code**, **Copy**, **Open the channel**, **Connect my game**, paste, send. Only you see the bot's answer.

The codes have no switch of their own: **Off** (see "Stopping it") stops them together with Connect Discord.

## 8. The Radio Tower (optional)

The same bot can send players alerts as private messages, once they build a Radio Tower. It needs no extra permission and no new key.

Do steps 1 to 6 first. Also check that the Privacy Policy with "Radio Tower" in it is live.

1. Set `RADIO_TOWER=on` for the game server. It counts from the next release or server restart.
2. Try it with your own account: build the tower, tap it, connect Discord. A test message arrives.
3. If none arrives: on Discord, right-click your server, open **Privacy Settings** and switch **Direct Messages** on.

To stop only the alerts, empty `RADIO_TOWER` and restart. Towers stay in the yards and send nothing.

## Stopping it

Press **Off** on the same page. The button goes away, codes no longer work, and Radio Towers stop sending. Players who connected stay connected and can still disconnect.
