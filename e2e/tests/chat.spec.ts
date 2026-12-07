import { expect, test } from "./fixtures";
import {
  bubble,
  contactItem,
  handlerCalls,
  openBubbleMenu,
  openConversation,
  openHarness,
  setHarnessFlag,
  typeAndSend,
} from "./helpers";

test.beforeEach(async ({ page }) => {
  await openHarness(page);
});

test.describe("conversation list", () => {
  test("loads conversations sorted by latest message", async ({ page }) => {
    const names = await page.getByTestId("chat-contact").allInnerTexts();
    expect(names).toHaveLength(2);
    // c1's last message is the newest active conversation.
    expect(names[0]).toContain("Sara Ahmadi");
    expect((await handlerCalls(page, "fetchConversations"))[0]?.args[0]).toMatchObject({ state: "active" });
    await expect(page.getByRole("button", { name: "Active", pressed: true })).toBeVisible();
  });

  test("shows a formatted time, not a raw date", async ({ page }) => {
    // Every seeded last message is from today, so each row shows a time like "10:41".
    for (const row of await page.getByTestId("chat-contact").all()) {
      await expect(row).not.toContainText("GMT");
      await expect(row).toContainText(/\d{1,2}:\d{2}/);
    }
  });

  test("keeps its reset inside the chat", async ({ page }) => {
    const layout = await page.evaluate(() => {
      const host = document.createElement("h1");
      host.textContent = "host heading";
      document.body.append(host);
      const style = getComputedStyle(host);
      const panel = document.querySelector<HTMLElement>(".vue-chat")!;
      return {
        hostMargin: parseFloat(style.marginTop),
        hostFontSize: parseFloat(style.fontSize),
        chatBoxSizing: getComputedStyle(panel).boxSizing,
      };
    });
    // Browser defaults survive outside the chat...
    expect(layout.hostMargin).toBeGreaterThan(0);
    expect(layout.hostFontSize).toBeGreaterThan(16);
    // ...while the chat itself gets the reset it relies on.
    expect(layout.chatBoxSizing).toBe("border-box");
  });

  test("shows the empty placeholder until a conversation is picked", async ({
    page,
  }) => {
    await expect(page.getByText("No conversation selected yet")).toBeVisible();
    await openConversation(page, "c1");
    await expect(page.getByText("No conversation selected yet")).toHaveCount(0);
  });

  test("filters by state", async ({ page }) => {
    await page.getByText("Ended", { exact: true }).first().click();
    await expect(page.getByTestId("chat-contact")).toHaveCount(1);
    await expect(contactItem(page, "c3")).toBeVisible();

    await page.getByText("Active", { exact: true }).first().click();
    await expect(page.getByTestId("chat-contact")).toHaveCount(2);
    await expect(contactItem(page, "c3")).toHaveCount(0);
    await page.getByRole("button", { name: "Active" }).click();
    await expect(page.getByRole("button", { name: "Active", pressed: true })).toBeVisible();
  });

  test("searches by name", async ({ page }) => {
    await page.getByTestId("chat-search").fill("nima");
    await expect(page.getByTestId("chat-contact")).toHaveCount(1);
    await expect(contactItem(page, "c2")).toBeVisible();

    await page.getByTestId("chat-search-clear").click();
    await expect(page.getByTestId("chat-search")).toHaveValue("");
    await expect(page.getByTestId("chat-contact")).toHaveCount(2);
  });

  test("says when a search finds nothing", async ({ page }) => {
    await page.getByTestId("chat-search").fill("zzz");
    await expect(page.getByTestId("chat-search-empty")).toContainText("zzz");

    await page.getByRole("button", { name: "Clear search" }).last().click();
    await expect(page.getByTestId("chat-contact")).toHaveCount(2);
  });
});

test.describe("messaging", () => {
  test.beforeEach(async ({ page }) => {
    await openConversation(page, "c1");
  });

  test("renders the conversation history and marks it read", async ({
    page,
  }) => {
    await expect(bubble(page, "Hello from Sara")).toBeVisible();
    await expect(bubble(page, "Hi Sara, how are you?")).toBeVisible();
    await expect(bubble(page, "Ready for the video call?")).toBeVisible();
    // Up to the newest message, so the host can move the viewer's read pointer.
    expect(await handlerCalls(page, "markRead")).toContainEqual({
      fn: "markRead",
      args: ["c1", "c1-m3"],
    });
  });

  test("marks a message that arrives while the conversation is open as read", async ({
    page,
  }) => {
    await page.evaluate(() => {
      const store = (window as any).__harness.messagesStore;
      const list = store.messagesMap.c1;
      // From Sara, like list[0].
      store.messagesMap.c1 = [
        ...list,
        { ...list[0], id: "c1-live", text: "Are you there?", date: new Date() },
      ];
    });
    await expect
      .poll(async () => (await handlerCalls(page, "markRead")).map((c) => c.args))
      .toContainEqual(["c1", "c1-live"]);
  });

  test("says who read your message", async ({ page }) => {
    await openBubbleMenu(page, "Hi Sara, how are you?");
    await expect(page.getByTestId("message-readers")).toContainText("Sara Ahmadi");
    expect(await handlerCalls(page, "fetchReaders")).toContainEqual({
      fn: "fetchReaders",
      args: ["c1-m2"],
    });
  });

  test("lists everyone who read your message in a group", async ({ page }) => {
    await page.evaluate(() => {
      (window as any).__harness.state.readers["c1-m2"] = [
        { id: "u1", name: "Nima", lastName: "Karimi" },
        { id: "u2", name: "Leila", lastName: "Moradi" },
        { id: "u3", name: "Sara", lastName: "Ahmadi" },
      ];
    });
    await openBubbleMenu(page, "Hi Sara, how are you?");
    const row = page.getByTestId("message-readers");
    await expect(row).toContainText("Seen by 3");
    // Opens on hover, like any ContextMenu submenu; a click on top of that would toggle it shut.
    await row.hover();
    await expect(page.getByTestId("message-reader")).toHaveCount(3);
    await expect(page.getByTestId("message-reader").first()).toContainText("Nima Karimi");
  });

  test("offers no readers on someone else's message", async ({ page }) => {
    await openBubbleMenu(page, "Hello from Sara");
    await expect(page.getByRole("menuitem", { name: "Reply", exact: true })).toBeVisible();
    await expect(page.getByTestId("message-readers")).toHaveCount(0);
    expect(await handlerCalls(page, "fetchReaders")).toEqual([]);
  });

  test("turns a sent message into a seen one on a read receipt", async ({ page }) => {
    await typeAndSend(page, "Did you get this?");
    await expect(bubble(page, "Did you get this?")).toBeVisible();

    // The server id, once the send settles.
    const newestId = () =>
      page.evaluate(() => {
        const list = (window as any).__harness.messagesStore.messagesMap.c1;
        return list[list.length - 1].id as string;
      });
    await expect.poll(newestId).not.toMatch(/^tmp-/);
    const id = await newestId();

    await openBubbleMenu(page, "Did you get this?");
    await expect(page.getByText("Sent", { exact: true })).toBeVisible();
    await page.keyboard.press("Escape");

    await page.evaluate((id) => (window as any).__harness.messagesStore.markSeenUpTo("c1", id), id);
    await openBubbleMenu(page, "Did you get this?");
    await expect(page.getByText("Seen", { exact: true })).toBeVisible();
  });

  test("sends a text message", async ({ page }) => {
    await typeAndSend(page, "A brand new message");
    await expect(bubble(page, "A brand new message")).toBeVisible();
    await expect(page.getByTestId("chat-input")).toHaveText("");

    await expect
      .poll(async () => (await handlerCalls(page, "sendMessage")).length)
      .toBe(1);
    const [call] = await handlerCalls(page, "sendMessage");
    expect(call.args[0]).toMatchObject({
      conversationId: "c1",
      senderId: "me",
      type: "text",
      text: "A brand new message",
    });
    // The contact list preview follows the newest message.
    await expect(contactItem(page, "c1")).toContainText("A brand new message");
  });

  test("marks a failed send and retries it", async ({ page }) => {
    await setHarnessFlag(page, "failNextSend");
    await typeAndSend(page, "This one fails first");
    const failed = bubble(page, "This one fails first");
    await expect(failed).toBeVisible();
    await expect
      .poll(async () => (await handlerCalls(page, "sendMessage")).length)
      .toBe(1);

    // BubbleStatus offers a retry on failed messages.
    await failed.locator("svg").last().click();
    await expect
      .poll(async () => (await handlerCalls(page, "sendMessage")).length)
      .toBe(2);
    await expect(failed).toBeVisible();
  });

  test("replies to a message", async ({ page }) => {
    await openBubbleMenu(page, "Ready for the video call?");
    await page.getByText("Reply", { exact: true }).click();
    await typeAndSend(page, "Yes, calling now");

    await expect
      .poll(async () => (await handlerCalls(page, "sendMessage")).length)
      .toBe(1);
    const [call] = await handlerCalls(page, "sendMessage");
    expect(call.args[0]).toMatchObject({
      text: "Yes, calling now",
      repliedTo: { id: "c1-m3" },
    });
    await expect(bubble(page, "Yes, calling now")).toContainText(
      "Ready for the video call?",
    );
  });

  test("edits an own message", async ({ page }) => {
    await openBubbleMenu(page, "Hi Sara, how are you?");
    await page.getByRole("menuitem", { name: "Edit", exact: true }).click();

    const input = page.getByTestId("chat-input");
    await expect(input).toHaveText("Hi Sara, how are you?");
    await input.press("ControlOrMeta+a");
    await input.pressSequentially("Edited greeting");
    await input.press("Enter");

    await expect(bubble(page, "Edited greeting")).toBeVisible();
    await expect
      .poll(() => handlerCalls(page, "editMessage"))
      .toEqual([{ fn: "editMessage", args: ["c1-m2", "Edited greeting"] }]);
  });

  test("rolls back a failed edit", async ({ page }) => {
    await setHarnessFlag(page, "failNextEdit");
    await openBubbleMenu(page, "Hi Sara, how are you?");
    await page.getByRole("menuitem", { name: "Edit", exact: true }).click();
    const input = page.getByTestId("chat-input");
    await input.press("ControlOrMeta+a");
    await input.pressSequentially("Will not stick");
    await input.press("Enter");

    await expect(bubble(page, "Hi Sara, how are you?")).toBeVisible();
    await expect(bubble(page, "Will not stick")).toHaveCount(0);
  });

  test("deletes a message after confirmation", async ({ page }) => {
    await openBubbleMenu(page, "Hi Sara, how are you?");
    await page.getByText("Delete message", { exact: true }).click();
    await page.getByRole("button", { name: "Delete", exact: true }).click();

    await expect(bubble(page, "Hi Sara, how are you?")).toHaveCount(0);
    await expect
      .poll(() => handlerCalls(page, "deleteMessages"))
      .toEqual([{ fn: "deleteMessages", args: [["c1-m2"]] }]);
  });

  test("restores messages when delete fails", async ({ page }) => {
    await setHarnessFlag(page, "failNextDelete");
    await openBubbleMenu(page, "Hi Sara, how are you?");
    await page.getByText("Delete message", { exact: true }).click();
    await page.getByRole("button", { name: "Delete", exact: true }).click();

    await expect
      .poll(async () => (await handlerCalls(page, "deleteMessages")).length)
      .toBe(1);
    await expect(bubble(page, "Hi Sara, how are you?")).toBeVisible();
  });

  test("selects several messages", async ({ page }) => {
    await openBubbleMenu(page, "Hello from Sara");
    await page.getByText("Select", { exact: true }).click();
    const selected = () =>
      page.evaluate(
        () => (window as any).__harness.messagesStore.selectedArray.length,
      );
    // The menu action runs after its close animation.
    await expect.poll(selected).toBe(1);
    await expect(page.getByText("Delete message", { exact: true })).toBeHidden();
    await bubble(page, "Ready for the video call?")
      .getByText("Ready for the video call?")
      .click();

    await expect.poll(selected).toBe(2);
  });

  test("copies only the text of the selected messages", async ({ page }) => {
    await openBubbleMenu(page, "Hello from Sara");
    await page.getByText("Select", { exact: true }).click();
    await bubble(page, "Ready for the video call?")
      .getByText("Ready for the video call?")
      .click();

    await openBubbleMenu(page, "Ready for the video call?");
    await page.getByRole("menuitem", { name: "Copy", exact: true }).click();

    // No sender, no time: just what was written, one message per paragraph.
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toBe("Hello from Sara\n\nReady for the video call?");
  });

  test("sends a file attachment with upload progress", async ({ page }) => {
    await page.getByTestId("chat-attach").click();
    const chooser = page.waitForEvent("filechooser");
    await page.getByText("File", { exact: true }).click();
    await (
      await chooser
    ).setFiles({
      name: "notes.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("hello from the e2e suite"),
    });
    await page.getByRole("button", { name: "Send", exact: true }).click();

    await expect
      .poll(async () => (await handlerCalls(page, "sendMessage")).length)
      .toBe(1);
    const [call] = await handlerCalls(page, "sendMessage");
    expect(call.args[0]).toMatchObject({ type: "file", fileName: "notes.txt" });
    await expect(bubble(page, "notes.txt")).toBeVisible();
  });

  test("lets user cancel sending a file attachment", async ({ page }) => {
    await page.getByTestId("chat-attach").click();
    const chooser = page.waitForEvent("filechooser");
    await page.getByText("File", { exact: true }).click();
    await (
      await chooser
    ).setFiles({
      name: "cancel-doc.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("content to cancel"),
    });
    await page.getByRole("button", { name: "Send", exact: true }).click();

    // The cancel button is visible on the uploading file bubble
    const cancelBtn = page.getByRole("button", { name: "Cancel upload" });
    await expect(cancelBtn).toBeVisible();
    await cancelBtn.click();

    // The temporary message is removed from the thread
    await expect(page.getByText("cancel-doc.txt")).toBeHidden();
  });

  test("lets picked files be removed and added to before sending", async ({ page }) => {
    const text = (name: string) => ({ name, mimeType: "text/plain", buffer: Buffer.from(name) });
    await page.getByTestId("chat-attach").click();
    let chooser = page.waitForEvent("filechooser");
    await page.getByText("File", { exact: true }).click();
    // The unsafe one is refused, and the toast says so.
    await (await chooser).setFiles([text("a.txt"), text("b.txt"), text("setup.exe")]);

    const dialog = page.getByTestId("chat-attach-dialog");
    await expect(page.getByText("1 file wasn't added")).toBeVisible();
    await expect(dialog.getByText("Send files")).toBeVisible();
    await expect(dialog.getByText(/^2 files ·/)).toBeVisible();

    await dialog.getByRole("button", { name: "Remove a.txt" }).click();
    await expect(dialog.getByText(/^1 file ·/)).toBeVisible();

    chooser = page.waitForEvent("filechooser");
    await dialog.getByRole("button", { name: "Add more" }).click();
    await (await chooser).setFiles([text("c.txt")]);
    await expect(dialog.getByText(/^2 files ·/)).toBeVisible();

    // Enter in the caption sends, as in the message box.
    await dialog.getByRole("textbox", { name: "Add a caption" }).fill("two notes");
    await dialog.getByRole("textbox", { name: "Add a caption" }).press("Enter");

    await expect
      .poll(async () => (await handlerCalls(page, "sendMessage")).length)
      .toBe(3);
    const sent = (await handlerCalls(page, "sendMessage")).map((c) => c.args[0]);
    expect(sent).toMatchObject([
      { type: "text", text: "two notes" },
      { type: "file", fileName: "b.txt" },
      { type: "file", fileName: "c.txt" },
    ]);
    await expect(dialog).toHaveCount(0);
  });

  test("inserts an emoji from the picker, loaded on first use", async ({ page }) => {
    await expect(page.getByTestId("chat-emoji-picker")).toHaveCount(0);
    await page.getByTestId("chat-emoji").click();
    await page.getByRole("button", { name: "grinning face", exact: true }).click();
    await expect(page.getByTestId("chat-input")).toContainText("😀");
  });

  test("finds emoji by name and picks one from the keyboard", async ({ page }) => {
    await page.getByTestId("chat-emoji").click();
    // The phone layout's picker is mounted too, hidden; this is the popover's.
    const picker = page.locator(".p-popover").getByTestId("chat-emoji-picker");
    const search = picker.getByTestId("chat-emoji-search");
    await search.fill("thumbs up");
    await expect(page.getByRole("button", { name: "thumbs up", exact: true })).toBeVisible();
    await search.press("ArrowDown");
    await expect(page.getByRole("button", { name: "thumbs up", exact: true })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("chat-input")).toContainText("👍");

    await search.fill("zzqx");
    await expect(picker).toContainText("No emoji match");
  });

  test("keeps a per-conversation draft", async ({ page }) => {
    const input = page.getByTestId("chat-input");
    await input.click();
    await input.pressSequentially("unsent draft");

    await openConversation(page, "c2");
    await expect(page.getByTestId("chat-input")).toHaveText("");

    await openConversation(page, "c1");
    await expect(page.getByTestId("chat-input")).toHaveText("unsent draft");
  });
});

test.describe("conversation lifecycle", () => {
  test("locks the input on ended conversations", async ({ page }) => {
    await openConversation(page, "c3");
    await expect(page.getByText("This conversation has ended")).toBeVisible();
    await expect(page.getByTestId("chat-input")).toHaveCount(0);
  });

  test("ends an active conversation", async ({ page }) => {
    await openConversation(page, "c1");
    await page.getByTestId("chat-more-options").click();
    await page.getByText("End conversation", { exact: true }).click();
    await page.getByRole("button", { name: "End", exact: true }).click();

    await expect
      .poll(() => handlerCalls(page, "endConversation"))
      .toEqual([{ fn: "endConversation", args: ["c1"] }]);
    await expect(page.getByText("This conversation has ended")).toBeVisible();
    await expect(page.getByTestId("chat-input")).toHaveCount(0);
  });

  test("Escape closes an open menu, not the conversation", async ({ page }) => {
    await openConversation(page, "c1");
    await page.getByTestId("chat-more-options").click();
    await expect(page.getByText("End conversation", { exact: true })).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(page.getByText("End conversation", { exact: true })).toHaveCount(0);
    await expect(page.getByTestId("chat-input")).toBeVisible();

    // With nothing open, Escape still closes the conversation.
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("chat-input")).toHaveCount(0);
  });

  test("the header opens and closes the contact info", async ({ page }) => {
    await openConversation(page, "c1");
    const panel = page.getByTestId("chat-profile");
    await expect(panel).toHaveAttribute("aria-hidden", "true");

    await page.getByTestId("chat-toggle-info").click();
    await expect(panel).toHaveAttribute("aria-hidden", "false");
    await expect(panel).toContainText("Sara Ahmadi");
    await expect(page.getByTestId("chat-toggle-info")).toHaveAttribute("aria-pressed", "true");

    await page.getByTestId("chat-profile-close").click();
    await expect(panel).toHaveAttribute("aria-hidden", "true");
  });

  test("offers voice and video calls, and none once ended", async ({ page }) => {
    await openConversation(page, "c1");
    await expect(page.getByTestId("chat-start-voice-call")).toBeVisible();
    await expect(page.getByTestId("chat-start-call")).toBeVisible();

    await openConversation(page, "c3");
    await expect(page.getByTestId("chat-start-call")).toHaveCount(0);
    await expect(page.getByTestId("chat-start-voice-call")).toHaveCount(0);
  });

  test("text-only conversations have no call button", async ({ page }) => {
    await openConversation(page, "c2");
    await expect(page.getByTestId("chat-start-call")).toHaveCount(0);
  });
});

test.describe("images", () => {
  test("the viewer mounts on first open", async ({ page }) => {
    await openConversation(page, "c2");
    // Not mounted up front: one idle full-screen overlay per image bubble adds up.
    await expect(page.getByTestId("image-viewer")).toHaveCount(0);

    await page.getByTestId("bubble-image").click();
    await expect(page.getByTestId("image-viewer")).toHaveAttribute("data-open", "true");

    await page.keyboard.press("Escape");
    await expect(page.locator('[data-testid="image-viewer"][data-open="true"]')).toHaveCount(0);
    // Escape was for the viewer, not the conversation behind it.
    await expect(page.getByTestId("chat-input")).toBeVisible();
  });

  test("a photo has nothing to copy", async ({ page }) => {
    await openConversation(page, "c2");
    await page.getByTestId("bubble-image").click({ button: "right" });

    await expect(page.getByRole("menuitem", { name: "Reply", exact: true })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Copy", exact: true })).toHaveCount(0);
  });

  test("an album opens at the tapped item and steps through photos and videos", async ({ page }) => {
    await openConversation(page, "c2");
    await page.getByTestId("bubble-media-item").nth(1).click();

    // The conversation's earlier photo comes first, then the album's three items.
    const counter = page.getByTestId("viewer-counter");
    await expect(counter).toHaveText("3 of 4");
    await expect(page.getByTestId("viewer-video")).toBeVisible();

    await page.keyboard.press("ArrowRight");
    await expect(counter).toHaveText("4 of 4");
    await expect(page.getByTestId("viewer-image")).toBeVisible();

    await page.getByRole("button", { name: "Previous" }).click();
    await page.getByRole("button", { name: "Previous" }).click();
    await page.getByRole("button", { name: "Previous" }).click();
    await expect(counter).toHaveText("1 of 4");
    // At the start there is nowhere further back to go, so the arrow is hidden.
    await expect(
      page.getByRole("button", { name: "Previous", exact: true, includeHidden: true }),
    ).toBeHidden();

    await page.getByTestId("viewer-close").click();
    await expect(page.locator('[data-testid="image-viewer"][data-open="true"]')).toHaveCount(0);
  });

  test("a small photo is scaled up to fill the viewer", async ({ page }) => {
    // 1x1 PNG standing in for a photo smaller than its bubble.
    const tiny = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==",
      "base64",
    );
    await page.route("https://example.com/photo.png", (route) =>
      route.fulfill({ body: tiny, contentType: "image/png" }),
    );
    await openConversation(page, "c2");
    await page.getByTestId("bubble-image").click();

    const img = page.getByTestId("viewer-image").locator("img");
    await expect.poll(async () => (await img.boundingBox())?.width ?? 0).toBeGreaterThan(300);
  });

  test("zoom buttons, a tap beside the photo closes, and the next message's photos follow", async ({ page }) => {
    await openConversation(page, "c2");
    await page.getByTestId("bubble-image").click();
    const stage = page.getByTestId("viewer-image");

    await expect(page.getByRole("button", { name: "Zoom out" })).toBeDisabled();
    await page.getByRole("button", { name: "Zoom in" }).click();
    await expect(stage).toHaveAttribute("data-zoomed", "true");
    await page.getByRole("button", { name: "Zoom out" }).click();
    await expect(stage).toHaveAttribute("data-zoomed", "false");

    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("viewer-counter")).toHaveText("2 of 4");

    await page.mouse.click(40, 400);
    await expect(page.locator('[data-testid="image-viewer"][data-open="true"]')).toHaveCount(0);
  });

  test("a video plays and pauses with the viewer's controls", async ({ page }) => {
    await openConversation(page, "c2");
    await page.getByTestId("bubble-media-item").nth(1).click();

    const video = page.getByTestId("viewer-video");
    // Opened by a click, so it starts on its own.
    await expect(video).toHaveAttribute("data-playing", "true");
    await page.getByTestId("viewer-play").click();
    await expect(video).toHaveAttribute("data-playing", "false");
    await expect(page.getByRole("slider", { name: "Seek" })).toBeVisible();
  });

  test("video keyboard shortcuts, mute toggle, and speed cycling work", async ({ page }) => {
    await openConversation(page, "c2");
    await page.getByTestId("bubble-media-item").nth(1).click();

    const video = page.getByTestId("viewer-video");
    await expect(video).toHaveAttribute("data-playing", "true");

    await page.keyboard.press("k");
    await expect(video).toHaveAttribute("data-playing", "false");
    await page.keyboard.press("k");
    await expect(video).toHaveAttribute("data-playing", "true");

    await expect(page.getByRole("button", { name: "Mute", exact: true })).toBeVisible();
    await page.keyboard.press("m");
    await expect(page.getByRole("button", { name: "Unmute", exact: true })).toBeVisible();

    const speedBtn = page.getByRole("button", { name: "Playback speed" });
    await expect(speedBtn).toHaveText("1x");
    await speedBtn.click();
    await expect(speedBtn).toHaveText("1.25x");
  });

  test("a photo zooms on double click and resets", async ({ page }) => {
    await openConversation(page, "c2");
    await page.getByTestId("bubble-media-item").first().click();

    const stage = page.getByTestId("viewer-image");
    await expect(stage).toHaveAttribute("data-zoomed", "false");
    await stage.locator("img").dblclick();
    await expect(stage).toHaveAttribute("data-zoomed", "true");

    await page.getByRole("button", { name: "Reset zoom" }).click();
    await expect(stage).toHaveAttribute("data-zoomed", "false");
  });

  test("the profile's media tab opens a photo in the zoomable viewer", async ({ page }) => {
    await openConversation(page, "c2");
    await page.getByTestId("chat-toggle-info").click();
    await page.getByTestId("profile-media-item").first().click();

    const viewer = page.locator('[data-testid="image-viewer"][data-open="true"]');
    const stage = page.getByTestId("viewer-image");
    await expect(viewer).toBeVisible();
    await expect(stage).toHaveAttribute("data-zoomed", "false");

    const box = (await stage.locator("img").boundingBox())!;
    await page.mouse.move(box.x + box.width / 4, box.y + box.height / 4);
    await page.mouse.wheel(0, -400);
    await expect(stage).toHaveAttribute("data-zoomed", "true");

    const inner = stage.locator("> div");
    const before = await inner.evaluate((el) => el.style.transform);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 5 });
    await page.mouse.up();
    expect(await inner.evaluate((el) => el.style.transform)).not.toBe(before);

    await page.getByRole("button", { name: "Reset zoom" }).click();
    await expect(stage).toHaveAttribute("data-zoomed", "false");
    await page.getByRole("button", { name: "Zoom in" }).click();
    await expect(stage).toHaveAttribute("data-zoomed", "true");

    await page.keyboard.press("Escape");
    await expect(viewer).toHaveCount(0);
  });

  test("removes a photo or video before sending", async ({ page }) => {
    await openConversation(page, "c2");
    await page.getByTestId("chat-attach").click();
    let chooser = page.waitForEvent("filechooser");
    await page.getByTestId("chat-attach-photo").click();
    await (await chooser).setFiles(["e2e/harness/public/sample.jpg"]);
    chooser = page.waitForEvent("filechooser");
    const dialog = page.getByTestId("chat-attach-dialog");
    await dialog.getByRole("button", { name: "Add more" }).click();
    await (await chooser).setFiles(["e2e/harness/public/sample.webm"]);

    // Two items: each tile in the grid has its own remove button.
    await dialog.getByRole("button", { name: "Remove sample.webm" }).click();
    await expect(dialog.getByRole("button", { name: "Remove sample.webm" })).toHaveCount(0);
    // One left: shown large, with its remove button in the corner.
    await expect(dialog.getByRole("button", { name: "Remove sample.jpg" })).toBeVisible();
  });

  test("sends photos and videos picked together as one album", async ({ page }) => {
    await openConversation(page, "c2");
    await page.getByTestId("chat-attach").click();
    let chooser = page.waitForEvent("filechooser");
    await page.getByTestId("chat-attach-photo").click();
    await (await chooser).setFiles(["e2e/harness/public/sample.jpg"]);
    // An album started from photos takes videos too.
    chooser = page.waitForEvent("filechooser");
    await page.getByTestId("chat-attach-dialog").getByRole("button", { name: "Add more" }).click();
    await (await chooser).setFiles(["e2e/harness/public/sample.webm"]);

    await expect(page.getByText("Send photos and videos")).toBeVisible();
    await page.getByTestId("chat-attach-compress-switch").click();
    await page.getByRole("button", { name: "Send", exact: true }).click();

    await expect
      .poll(async () => (await handlerCalls(page, "sendMessage")).length)
      .toBe(1);
    const [call] = await handlerCalls(page, "sendMessage");
    expect(call.args[0]).toMatchObject({
      type: "image",
      media: [{ kind: "image" }, { kind: "video" }],
    });
    // Hosts that only know photos still get the photo.
    expect(call.args[0].imageUrl).toHaveLength(1);
    expect(call.args[0].compressMedia).toBe(false);
  });

  test("offers photo, video and file in a keyboard-friendly attach menu", async ({ page }) => {
    await openConversation(page, "c1");
    const attach = page.getByTestId("chat-attach");
    await attach.click();
    const menu = page.getByRole("menu", { name: "Attach" });
    await expect(menu.getByRole("menuitem")).toHaveCount(3);
    await expect(page.getByTestId("chat-attach-photo")).toBeFocused();

    await page.keyboard.press("ArrowDown");
    await expect(page.getByTestId("chat-attach-video")).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowUp");
    await expect(page.getByTestId("chat-attach-file")).toBeFocused();

    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await expect(attach).toBeFocused();
  });

  test("compresses a video in its bubble, then uploads it", async ({ page }) => {
    await openConversation(page, "c1");
    // A failed send keeps the compressed copy for the retry, so it can be inspected here.
    await setHarnessFlag(page, "failNextSend");
    await page.getByTestId("chat-attach").click();
    const chooser = page.waitForEvent("filechooser");
    await page.getByTestId("chat-attach-video").click();
    await (await chooser).setFiles(["e2e/harness/public/sample-large.webm"]);

    const dialog = page.getByTestId("chat-attach-dialog");
    await expect(dialog.getByText("Send video")).toBeVisible();
    await expect(dialog.getByTestId("chat-attach-compress-switch")).toBeVisible();
    await expect(dialog.getByText("Do Compress")).toBeVisible();
    await expect(dialog.getByTestId("chat-attach-send")).toBeEnabled();
    // Sending doesn't wait: the bubble shows the compression, then the upload.
    await dialog.getByTestId("chat-attach-send").click();
    await expect(dialog).toBeHidden();

    const progress = page.getByTestId("upload-progress");
    await expect(progress).toHaveAttribute("data-phase", "compress");
    await expect(progress).toContainText("Compressing…");
    await expect(progress).toHaveAttribute("data-phase", "upload", { timeout: 45_000 });
    await expect(progress).toContainText("Uploading…");

    await expect
      .poll(async () => (await handlerCalls(page, "sendMessage")).length)
      .toBe(1);
    const [call] = await handlerCalls(page, "sendMessage");
    expect(call.args[0]).toMatchObject({ type: "image", media: [{ kind: "video" }] });

    const sent = await page.evaluate(async (url) => {
      const blob = await fetch(url).then((r) => r.blob());
      return { type: blob.type, size: blob.size };
    }, call.args[0].media[0].url);
    expect(sent.type).toBe("video/mp4");
    expect(sent.size).toBeLessThan(1_148_922 * 0.9);

    // The retry uploads the same copy without compressing again.
    await page.getByRole("button", { name: "Not sent. Tap to retry" }).click();
    await expect
      .poll(async () => (await handlerCalls(page, "sendMessage")).length)
      .toBe(2);
    const [, retry] = await handlerCalls(page, "sendMessage");
    expect(retry.args[0].media[0].url).toBe(call.args[0].media[0].url);

    // The bubble shows the final compressed video and its compressed size (not pre-compressed)
    await expect(page.getByTestId("upload-progress")).toBeHidden({ timeout: 15_000 });
    const bubble = page.getByTestId("bubble-image").last();
    const video = bubble.locator("video");
    await expect(video).toHaveAttribute("src", new RegExp(`^${call.args[0].media[0].url}`));
    const badge = bubble.locator(".tabular-nums");
    await expect(badge).toBeVisible();
    const badgeText = await badge.innerText();
    expect(badgeText).not.toContain("1.1 MB");
  });

  test("lets user cancel sending a video", async ({ page }) => {
    await openConversation(page, "c1");
    await page.getByTestId("chat-attach").click();
    const chooser = page.waitForEvent("filechooser");
    await page.getByTestId("chat-attach-video").click();
    await (await chooser).setFiles(["e2e/harness/public/sample-large.webm"]);

    const dialog = page.getByTestId("chat-attach-dialog");
    await expect(dialog.getByTestId("chat-attach-send")).toBeEnabled();
    await dialog.getByTestId("chat-attach-send").click();
    await expect(dialog).toBeHidden();

    const progress = page.getByTestId("upload-progress");
    await expect(progress).toBeVisible();
    const cancelBtn = page.getByTestId("upload-progress-cancel");
    await expect(cancelBtn).toBeVisible();
    await cancelBtn.click();

    // The progress overlay and the message vanish from the thread
    await expect(progress).toBeHidden();
  });
});

test.describe("media cache", () => {
  test("downloads a file once, then serves it from the cache", async ({ page }) => {
    const download = () =>
      page.evaluate(async () => {
        const blob = await (window as any).__harness.mediaStore.download(
          "https://example.com/cached.txt",
        );
        return blob.size;
      });

    const first = await download();
    const second = await download();
    expect(second).toBe(first);
    expect(await handlerCalls(page, "download")).toHaveLength(1);
  });
});

test.describe("deep links", () => {
  test("a conversation no list has fetched can be added and opened", async ({ page }) => {
    // What a host does for /chat/<id> when the id isn't on a loaded page of the list.
    await page.evaluate(() => {
      const store = (window as any).__harness.chatStore;
      store.addContact({
        id: "c9",
        name: "Deep",
        lastName: "Link",
        isOnline: false,
        imageUrl: "",
        isActive: true,
        birthDate: new Date("1990-01-01"),
        serviceType: "chat",
        userType: ["user"],
      });
      store.setSelectedChat("c9");
    });
    await expect(contactItem(page, "c9")).toContainText("Deep Link");
    await expect(page.getByTestId("chat-input")).toBeVisible();
  });

  test("shows the newest messages when the conversation is open before they load", async ({
    page,
  }) => {
    // A fresh load of /chat/<id>: the pane is up with its contact before the first page of a
    // thread taller than the viewport arrives. The newest rows used to stay unrendered until the
    // user scrolled or sent something.
    await page.goto("/?open=c1&messageDelay=500&history=30");
    const newest = bubble(page, "Ready for the video call?");
    await expect(newest).toBeVisible();
    await expect(newest).toBeInViewport();
  });
});
