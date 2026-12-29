import { useId, useState } from "react";
import { BotAvatar, InitialsAvatar } from "../../apps/web/src/components/atoms/Avatar";
import { Button } from "../../apps/web/src/components/atoms/Button";
import { FileKindIcon } from "../../apps/web/src/components/atoms/icons/FileKindIcon";
import { Icon } from "../../apps/web/src/components/atoms/icons/Icon";
import { InstanceProviderMark } from "../../apps/web/src/components/atoms/icons/ProviderIcons";
import { IconTab, IconTabList } from "../../apps/web/src/components/atoms/IconTabs";
import { PickerPill } from "../../apps/web/src/components/atoms/PickerPill";
import { ServiceTile } from "../../apps/web/src/components/atoms/icons/ServiceIcon";
import { ShortcutHint } from "../../apps/web/src/components/atoms/ShortcutHint";
import { SteadyLabel } from "../../apps/web/src/components/atoms/SteadyLabel";
import { BotName, BotsCounted } from "../../apps/web/src/components/atoms/tako/BotName";
import { WorkingDots } from "../../apps/web/src/components/atoms/tako/WorkingIndicator";
import { Tabs } from "../../apps/web/src/components/atoms/Tabs";
import { TextButton } from "../../apps/web/src/components/atoms/TextButton";
import { UserFace } from "../../apps/web/src/components/atoms/UserAvatar";
import { FoldTree } from "../../apps/web/src/components/molecules/FoldTree";
import { GlassBar, GlassScroller, GlassScrollFrame } from "../../apps/web/src/components/molecules/GlassScrollFrame";
import { HoverCard } from "../../apps/web/src/components/molecules/HoverCard";
import { NoticeCard, NotNowButton } from "../../apps/web/src/components/molecules/NoticeCard";
import { PhotoStep } from "../../apps/web/src/components/molecules/PhotoStep";
import { UNTOUCHED_FRAMING } from "../../apps/web/src/components/molecules/profile-photo";
import { PickerFrame, usePicker } from "../../apps/web/src/components/molecules/PickerFrame";
import { SearchField } from "../../apps/web/src/components/molecules/SearchField";
import { TakoPicture } from "../../apps/web/src/components/molecules/TakoPicture";
import { TileStack } from "../../apps/web/src/components/molecules/TileStack";
import { Download } from "../../apps/web/src/icons";
import { FieldCell, FINGER, Group, Line } from "./design-system-page";

const nothing = () => undefined;
const APPS = ["Mail", "Trains", "Notes", "Photos", "Weather", "Maps"].map((label) => ({ label }));
const BOTS = [{ name: "Juniper", color: "blue", look: "headphones" }, { name: "Quill", color: "silver", look: "glasses", takoBody: "tall" }, { name: "Ember", color: "coral", takoBody: "squat" }, { name: "Poppy", color: "green", takoBody: "tiny" }] as const;
const FILES = ["photo.png", "trip.mp4", "song.mp3", "ticket.pdf", "costs.csv", "letter.docx", "talk.pptx", "data.json", "all.zip", "notes.txt", "other"];
const SERVICES = ["codex", "claudeAgent", "geminiAgent", "grokAgent", "mistral", "deepseekAgent", "aServiceWithNoMark"];

export function PicturesAndIcons() {
  return (
    <Group title="Bots, people and icons">
      <Line name="A bot">
        {[22, 32, 44].map((size) => <BotAvatar key={size} bot={{ name: "Pepper", color: "blue" }} size={size} animated={false} />)}
        <BotAvatar bot={{ name: "Basil", color: "green", look: "glasses" }} size={44} animated={false} />
      </Line>
      <Line name="A bot named in a sentence" className="text-body">{BOTS.map((bot) => <BotName key={bot.name} bot={bot} />)}<BotsCounted bots={BOTS}>4 bots</BotsCounted></Line>
      <Line name="A Tako on a page"><TakoPicture look="mug" /><TakoPicture look="plain" body="tall" /></Line>
      <Line name="A person">
        <UserFace account={{ id: "example-person" }} />
        <InitialsAvatar initials="AB" />
      </Line>
      <Line name="Icons"><Icon name="bell" size={14} /><Icon name="bell" /><Icon name="bell" size={20} /><Icon name="star" variant="filled" /></Line>
      <Line name="Apps">
        {[22, 32, 40].map((size) => <ServiceTile key={size} size={size} card={{ label: "Mail" }} />)}
        <TileStack tiles={APPS} size={32} under="var(--color-app)" />
      </Line>
      <Line name="Files">{FILES.map((name) => <FileKindIcon key={name} name={name} />)}</Line>
      <Line name="AI services">{SERVICES.map((driverKind) => <InstanceProviderMark key={driverKind} instance={{ driverKind }} size={20} />)}</Line>
      <Line name="In a quiet list">{SERVICES.map((driverKind) => <InstanceProviderMark key={driverKind} instance={{ driverKind }} size={20} subtle />)}</Line>
      <Line name="At work" className="text-ink-secondary"><WorkingDots /></Line>
    </Group>
  );
}

const SCENERY = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400"><rect width="640" height="400" fill="#bcd4e6"/><circle cx="320" cy="170" r="70" fill="#f6d38a"/><rect y="280" width="640" height="120" fill="#5b7f95"/></svg>`;
const picture = new Image();
picture.src = `data:image/svg+xml,${encodeURIComponent(SCENERY)}`;
await picture.decode();

interface Leg { id: string; name: string; runningInBranch: boolean; children: Leg[] }
const leg = (name: string, runningInBranch = false, children: Leg[] = []): Leg => ({ id: name, name, runningInBranch, children });
const TRIP = [leg("Plan the trip", true, [leg("Find a train", true), leg("Compare the prices", false, [leg("Ask the hotel")])]), leg("Book the seats")];

function Branches() {
  return (
    <FoldTree roots={TRIP} level="trip" nameInsetPx={8} label="Steps of the trip">
      {(step, branch) => (
        <div className="flex min-h-8 items-center gap-2 px-2 text-label touch:min-h-11">
          {step.name}
          {branch && <TextButton size="small" aria-expanded={branch.open} onClick={branch.toggle}>{branch.count} below</TextButton>}
        </div>
      )}
    </FoldTree>
  );
}

function CornerNotice() {
  const titleId = useId();
  return (
    <div className="relative h-36 transform-gpu">
      <NoticeCard titleId={titleId} icon={Download} title="Bring your chats along" onDismiss={nothing}>
        <p className="m-0 mt-1 ps-8 text-label text-ink-secondary">Tako found chats of another app on this computer.</p>
        <div className="mt-2 flex items-center justify-end gap-2"><NotNowButton onClick={nothing} /><Button size="row">Look at them</Button></div>
      </NoticeCard>
    </div>
  );
}

function ServiceTabs() {
  const [service, setService] = useState("codex");
  return (
    <Tabs value={service} onValueChange={setService}>
      <IconTabList label="Which AI">{SERVICES.slice(0, 4).map((driverKind) => <IconTab key={driverKind} value={driverKind} label={driverKind}><InstanceProviderMark instance={{ driverKind }} /></IconTab>)}</IconTabList>
    </Tabs>
  );
}

function SeatPicker() {
  const { button, frame } = usePicker();
  return (
    <>
      <PickerPill {...button} aria-label="Which seat" value="Window" level=" Quiet" mark={<Icon name="star" />} />
      <PickerFrame {...frame} label="Which seat" initialFocus="input" align="start" className="w-64 p-3">
        <SearchField label="Search seats" value="" onChange={nothing} />
      </PickerFrame>
    </>
  );
}

export function HelpersOfAPage() {
  const [query, setQuery] = useState("Lisbon");
  const [framing, setFraming] = useState(UNTOUCHED_FRAMING);
  return (
    <Group title="Parts of a page">
      <div className="grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2 xl:grid-cols-3">
        <FieldCell caption="Search in a list"><SearchField label="Search trips" value={query} onChange={setQuery} /></FieldCell>
        <FieldCell caption="Search, empty"><SearchField label="Search places" value="" onChange={nothing} /></FieldCell>
        <FieldCell caption="Search in a narrow window"><SearchField size="page" label="Search bots" value="" onChange={nothing} /></FieldCell>
        <FieldCell caption="Tabs with only an icon"><div data-presentation={FINGER ? "sheet" : undefined}><ServiceTabs /></div></FieldCell>
        <FieldCell caption="A picker"><SeatPicker /></FieldCell>
        <FieldCell caption="A shortcut in a menu"><span className="flex items-center justify-between text-label">Find in this chat<ShortcutHint id="find-conversation" /></span></FieldCell>
        <FieldCell caption="Words that change, one width"><span className="flex gap-2">{["Connect", "Connecting…"].map((word) => <Button key={word}><SteadyLabel words={["Connect", "Connecting…"]}>{word}</SteadyLabel></Button>)}</span></FieldCell>
        <FieldCell caption="A link that shows a card">
          <p className="m-0 text-label">
            The <HoverCard openAfterMs={350} closeAfterMs={150} className="rounded-field bg-menu p-3 text-label shadow-(--shadow-float)" card="Leaves at 9:10, arrives at 12:20">
              {(anchor) => <a {...anchor} href="https://example.com" className="underline">morning train</a>}
            </HoverCard> is on time.
          </p>
        </FieldCell>
        <FieldCell caption="A notice in the corner"><CornerNotice /></FieldCell>
        <FieldCell caption="A picture to frame"><PhotoStep picture={picture} framing={framing} onFrame={setFraming} /></FieldCell>
        <FieldCell caption="Steps under steps"><Branches /></FieldCell>
        <FieldCell caption="A list under a bar">
          <GlassScrollFrame className="h-48 overflow-hidden rounded-field [--glass-tint:var(--color-app)]">
            <GlassBar edge="top" className="px-2 py-1.5 text-label font-medium">Trains today</GlassBar>
            <GlassScroller>{Array.from({ length: 12 }, (_, hour) => <p key={hour} className="m-0 px-2 py-1.5 text-label">{hour + 8}:10</p>)}</GlassScroller>
          </GlassScrollFrame>
        </FieldCell>
      </div>
    </Group>
  );
}
