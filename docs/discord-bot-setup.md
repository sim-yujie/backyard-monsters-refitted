# Setting up the Discord bot

About 15 minutes. Do it on a computer, signed in to Discord as the server's owner.

**Never paste a key into a chat, an email or a picture. Not to Claude either.**

## 1. Make the bot

1. Open <https://discord.com/developers/applications>.
2. Press **New Application**. Name it, for example, `BYMR Reader`. Press **Create**.
3. On **General Information**, copy the **Application ID**. It is not secret. You need it in step 3.
4. Open **Installation** on the left. Set **Install Link** to **None**. Press **Save Changes**.
5. Open **Bot** on the left.
6. Switch **Public Bot** off, so nobody else can add it.
7. Under **Privileged Gateway Intents**, switch **Message Content Intent** on. Leave the other two off.
8. Press **Save Changes**.

## 2. Get the bot's key

1. Still on **Bot**, press **Reset Token** and confirm.
2. Press **Copy**. Discord shows the key only once.
3. Keep it in your password manager until step 6. If you lose it, press **Reset Token** again.

## 3. Add the bot to your server

1. Take this address and put your Application ID in place of `APPLICATION_ID`:

   `https://discord.com/oauth2/authorize?client_id=APPLICATION_ID&scope=bot&permissions=17179935744`

2. Open it in your browser. Pick your server. Press **Continue**, then **Authorize**.

It asks for three permissions:

- **View Channels** and **Read Message History**: to read.
- **Manage Threads**: to set a tag when you click it, and to see private ticket threads.

It does not ask to send messages.

## 4. Let it see the tickets

Ticket channels are usually private, so the bot must be let in.

1. On Discord, right-click the category your tickets are in. Press **Edit Category**, then **Permissions**.
2. Add the bot's role. Allow **View Channel** and **Read Message History**.
3. If your ticket tool has a list of support roles, add the bot's role there too. New tickets then include it.
4. If #suggestions is private, do steps 1 and 2 for that channel, and also allow **Manage Threads**.

## 5. Copy the numbers

1. On Discord, open **User Settings**, **Advanced**. Switch **Developer Mode** on.
2. Right-click each of these and press **Copy ID**. Put them in a note. They are not secret.

| What | Right-click on |
|---|---|
| Server | the server's name or picture |
| Suggestions | the #suggestions channel |
| Tickets | the category with the ticket channels. If your tickets are threads: the channel they are in. More than one: put commas between them |
| Not tickets (optional) | channels in that category that are no tickets, such as a log |
| Team (optional) | each helper who answers tickets. You are counted already |

## 6. Put the keys on the game server

You need a Claude key from <https://platform.claude.com>. Skip it below if it is already on the server.

1. Open your own terminal, not the chat with Claude.
2. Type:

   ```
   cd ~/Coding/backyard-monsters-refitted
   bash server/deploy/set-discord-keys.sh
   ```

3. Paste each thing it asks for and press Enter. The two keys stay invisible while you paste. Enter alone skips a line.
4. It ends with **Done**.

In the Claude Console, also set a **monthly spend limit of $20**. That is a second lock behind the bot's own limit.

## 7. Switch it on

The keys count from the next release or server restart.

First check that the Privacy Policy with Anthropic in its list of services is live (patch 13.4).

1. Open the dashboard: **Player support**, **Discord bot**.
2. Press **On**.
3. It should say **Connected** within a minute. It then reads the old suggestions. **Still to read** shows how many are left.

If something is wrong, the page says what:

| It says | Do this |
|---|---|
| Reading message content is not switched on | step 1, number 7, then Off and On |
| Discord refused the bot's key | step 2, step 6, then a server restart |
| The bot cannot see the suggestions channel | step 4 |
| A status tag is missing | the tags must be called Not planned, Already exists, Planned and Under review |

A tag of your own called "Done" is fine. The bot counts those posts as in the game.

A critical ticket also sends you a Telegram message, on the same line as the
game's other alerts.

## Stopping it

Press **Off** on the same page. To remove it for good, also remove the bot from your Discord server and press **Reset Token**.
