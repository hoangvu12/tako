import { action, answers, each, no, person, tool } from "./answers.ts";

export const TYPED_ANSWERS = answers(
  [action("thread.clear"), ["chat app /clear", "chat app /reset", "message box /clear"]],
  [action("thread.create"), ["chat app /new", "message box /new"]],
  [action("thread.compact"), ["message box /compact"]],
  [no("the hello a chat app sends when a chat is opened"), ["chat app /start"]],
  [no("a message to the bot, which then does the work"), ["message box /goal", "message box /learn", "message box /setup"]],
  [person({ spot: "message-box" }, "a message in the person's name is theirs to write"), ["tako edit", "tako run", "tako send"]],
  [person({ spot: "chat-app-chat" }, "what the person wants to hear from a chat they watch"), ["chat app /listen", "chat app /unlisten"]],
  [action("bot.interrupt"), ["tako interrupt"]],
  [action("bot.set-model"), ["tako set-model"]],
  [action("thread.export"), ["tako export"]],
  [action("team.export"), ["tako team export"]],
  [action("pairing.create"), ["tako pair"]],
  [action("session.revoke"), ["tako sessions revoke"]],
  [person({ spot: "server-terminal" }, "a server installs its updates itself; doing it by hand or stopping that is up to whoever runs it"), ["tako update", "tako update --auto", "tako update --no-auto", "tako update --yes", "tako update -y"]],
  [action("browser-engine.install"), ["tako browser --with-deps", "tako browser install", "tako browser setup"]],
  [tool("create_bot"), ["tako new-bot"]],
  [tool("propose_team_setup"), ["tako team apply"]],
  [person({ place: "connect-ai" }, "a key the person gives"), ["tako engine set"]],
  [person({ spot: "server-terminal" }, "no bot answers before the server runs"), ["tako serve", "tako setup", "tako start"]],
  [person({ spot: "server-terminal" }, "it decides whether the server itself runs, so it can't run on it"), ["tako service", "tako service --sentinel", "tako service install", "tako service uninstall"]],
  [person({ spot: "server-terminal" }, "a test of the person's own phone"), ["tako push test"]],
  [person({ spot: "server-terminal" }, "the rescue for a disk so full that no bot answers"), ["tako free-backup"]],
  [no("gives a script or another agent its own way to the server"), ["tako connect", "tako mcp"]],
  [no("prints something; it changes nothing"), each(`
    tako --help
    tako --version
    tako -h
    tako -v
    tako bots
    tako browser
    tako browser status
    tako doctor
    tako engine list
    tako events
    tako help
    tako messages
    tako models
    tako push
    tako push status
    tako sentinel
    tako sessions
    tako status
    tako version
    tako vps
    tako wait`)],
);
