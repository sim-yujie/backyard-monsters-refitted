/** The parts of Discord's objects the bot reads (API v10). Everything is optional that Discord may leave out. */

export const ChannelType = {
  Text: 0,
  Category: 4,
  Announcement: 5,
  AnnouncementThread: 10,
  PublicThread: 11,
  PrivateThread: 12,
  Forum: 15,
  Media: 16,
} as const;

export const isThreadType = (type: number): boolean => type >= 10 && type <= 12;

/** A channel the bot may not see comes with this flag and made-up details. */
const OBFUSCATED = 1 << 17;
export const isHidden = (channel: { flags?: number }): boolean => ((channel.flags ?? 0) & OBFUSCATED) !== 0;

export interface DiscordTag {
  readonly id: string;
  readonly name: string;
}

export interface DiscordChannel {
  readonly id: string;
  readonly type: number;
  readonly name?: string;
  readonly parent_id?: string | null;
  readonly owner_id?: string;
  readonly flags?: number;
  readonly available_tags?: readonly DiscordTag[];
  readonly applied_tags?: readonly string[];
  readonly last_message_id?: string | null;
  readonly thread_metadata?: {
    readonly archived?: boolean;
    readonly locked?: boolean;
    readonly archive_timestamp?: string;
    /** Minutes without a message after which Discord archives the thread by itself. */
    readonly auto_archive_duration?: number;
  };
}

export interface DiscordUser {
  readonly id: string;
  readonly username?: string;
  readonly global_name?: string | null;
  readonly bot?: boolean;
}

export interface DiscordAttachment {
  readonly id: string;
  readonly url: string;
  readonly size?: number;
  readonly content_type?: string;
  readonly width?: number | null;
  readonly height?: number | null;
}

export interface DiscordEmbed {
  readonly title?: string;
  readonly description?: string;
  readonly fields?: readonly { readonly name?: string; readonly value?: string }[];
}

export interface DiscordMessage {
  readonly id: string;
  readonly channel_id: string;
  readonly author?: DiscordUser;
  readonly webhook_id?: string;
  readonly content?: string;
  readonly edited_timestamp?: string | null;
  readonly attachments?: readonly DiscordAttachment[];
  readonly embeds?: readonly DiscordEmbed[];
  readonly mentions?: readonly DiscordUser[];
  readonly reactions?: readonly { readonly count: number; readonly emoji?: { readonly name?: string | null } }[];
}

export interface DiscordGuild {
  readonly id: string;
  readonly unavailable?: boolean;
  readonly owner_id?: string;
  readonly channels?: readonly DiscordChannel[];
  readonly threads?: readonly DiscordChannel[];
}

/** When a Discord id was made (its top bits are milliseconds since 2015). */
export const idTime = (id: string): Date => new Date(Number(BigInt(id) >> 22n) + 1_420_070_400_000);

export const channelLink = (guildId: string, channelId: string): string => `https://discord.com/channels/${guildId}/${channelId}`;
