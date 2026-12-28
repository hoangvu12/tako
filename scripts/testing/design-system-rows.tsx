import { useState, type ReactNode } from "react";
import { Button } from "../../apps/web/src/components/atoms/Button";
import { Off } from "../../apps/web/src/components/atoms/off";
import { RadioGroup } from "../../apps/web/src/components/atoms/Radio";
import { Icon } from "../../apps/web/src/components/atoms/icons/Icon";
import { BotSwitch } from "../../apps/web/src/components/molecules/BotSwitch";
import { Switch } from "../../apps/web/src/components/atoms/Switch";
import { CheckRow, ChoiceRow, SelectRow, SwitchRow } from "../../apps/web/src/components/molecules/ControlRows";
import { FoldedWords, FoldRow, FoldSection } from "../../apps/web/src/components/molecules/Fold";
import { Heading } from "../../apps/web/src/components/molecules/Heading";
import { HeldPlaces } from "../../apps/web/src/components/molecules/HeldPlaces";
import { HistoryRow } from "../../apps/web/src/components/molecules/HistoryRow";
import { LoadFailed, NotRefreshed, PageNotLoaded, Waiting } from "../../apps/web/src/components/molecules/LoadFailed";
import { MissingDevicesRow } from "../../apps/web/src/components/molecules/MissingDevicesLine";
import { PageIntro, PaneHeader, SidePageHead } from "../../apps/web/src/components/molecules/PageHead";
import { Problem } from "../../apps/web/src/components/molecules/Problem";
import { EmptyNote } from "../../apps/web/src/components/molecules/EmptyNote";
import { ColRow, CopyRow, ItemRow, NavRow, NoteRow, OpenRow } from "../../apps/web/src/components/molecules/Row";
import { Card, LabelAction, PanelSections, Rows, SettingsLook } from "../../apps/web/src/components/molecules/RowGroup";
import { SavedDate, SavedField, SavedTime } from "../../apps/web/src/components/molecules/SavedFields";
import { SheetPane } from "../../apps/web/src/components/molecules/SheetPane";
import { StaysOff } from "../../apps/web/src/components/molecules/StaysOff";
import { useSubPage } from "../../apps/web/src/components/molecules/sub-page";
import { Settings } from "../../apps/web/src/icons";
import { FINGER, Group, Line } from "./design-system-page";

const nothing = () => undefined;
const DAYS = [{ value: "monday", label: "Monday" }, { value: "friday", label: "Friday" }] as const;

const LOOKS = [
  { when: "Today 1:00 PM", title: "Told you: Lisbon is $80 cheaper", details: [
    { name: "Asked", text: "What changed since 8 AM? Does it save you time or money?" },
    { name: "Read", text: "Two airlines, your calendar" },
    { name: "Found", text: "The Friday flight fell from $420 to $340." },
    { name: "Did", text: "Wrote down the price, asked you about Friday" },
  ] },
  { when: "Today 8:00 AM", title: "Looked, nothing worth telling you", quiet: true, details: [{ name: "Read", text: "Two airlines" }] },
  { when: "Sun 5:00 PM", title: "Compared the hotels near the river", quiet: true, details: [{ name: "Read", text: "Four hotels" }] },
];

function Looks({ className }: { className: string }) {
  const [opened, setOpened] = useState<string | null>(LOOKS[0]!.when);
  return (
    <div className={`@container w-full ${className}`}>
      <Rows look="page">
        <ul className="contents">
          {LOOKS.map((look) => <HistoryRow key={look.when} {...look} open={look.when === opened} onToggle={() => setOpened(look.when === opened ? null : look.when)} />)}
        </ul>
      </Rows>
    </div>
  );
}

function AllRows() {
  const [notify, setNotify] = useState(true);
  const [starts, setStarts] = useState<(typeof DAYS)[number]["value"]>("monday");
  const [watched, setWatched] = useState(true);
  const [seat, setSeat] = useState(true);
  const [flight, setFlight] = useState("morning");
  return (
    <>
      <Card label="Pepper" action={<LabelAction onClick={nothing}>Add a trip</LabelAction>} footnote="Pepper sees only the trips you add here.">
        <NavRow title="Next trip" value="Lisbon" onClick={nothing} />
        <NavRow title="Documents" hint="Tickets and bookings" icon={Settings} onClick={nothing} />
        <SwitchRow title="Reminders" hint="A day before each trip" checked={notify} onChange={() => setNotify(!notify)} />
        <SelectRow title="Week starts on" value={starts} options={DAYS} onChange={setStarts} />
        <ItemRow title="Saved places" hint="12 in four cities"><Button size="row" onClick={nothing}>Clear</Button></ItemRow>
        <ItemRow wholeLine title="Sign in to the ferry company" hint="Its page opens in your browser."><Button look="primary" size="row" onClick={nothing}>Connect</Button></ItemRow>
        <OpenRow title="Lisbon" hint="Three days in May" leading={<Icon name="globe" />} onOpen={nothing}><BotSwitch color="blue" aria-label="Watch the prices" checked={watched} onClick={() => setWatched(!watched)} /></OpenRow>
        <ColRow><span className="text-label">How early to be there</span><Button size="row" onClick={nothing}>Half an hour before</Button></ColRow>
        <CopyRow title="Booking code" text="7QK-2M4" />
        <NoteRow>Prices are checked once a day.</NoteRow>
        <FoldRow title="Earlier trips" value="2"><NavRow title="Porto" onClick={nothing} /><NavRow title="Madrid" onClick={nothing} /></FoldRow>
      </Card>
      <Card label="Leaving">
        <ItemRow title="From"><SavedField aria-label="From" value="Porto" onSave={nothing} className="w-32" /></ItemRow>
        <ItemRow title="Day"><SavedDate label="Day" value="2026-10-14" onSave={nothing} /></ItemRow>
        <ItemRow title="Time"><SavedTime label="Time" value="09:10" onSave={nothing} /></ItemRow>
      </Card>
      <Card label="Seat">
        <CheckRow title="By the window" checked={seat} onClick={() => setSeat(!seat)} />
        <RadioGroup label="Which flight" value={flight} onValueChange={setFlight} className="contents">
          <ChoiceRow value="morning" title="In the morning" />
          <ChoiceRow value="evening" title="In the evening" />
        </RadioGroup>
      </Card>
    </>
  );
}

const inSettings = (children: ReactNode) => <div className="w-full max-w-[560px]"><SettingsLook>{children}</SettingsLook></div>;

export function RowsAndCards() {
  const [trip, setTrip] = useState("Porto with the family");
  return (
    <Group title="Rows and cards">
      <Line name="In Settings" nameAtTop>
        {inSettings(<><AllRows /><FoldSection title="More"><Card><NavRow title="Trash" onClick={nothing} /></Card></FoldSection></>)}
      </Line>
      {!FINGER && <Line name="Beside a chat" nameAtTop><PanelSections className="w-full max-w-[330px]"><AllRows /></PanelSections></Line>}
      <Line name="On a page" nameAtTop>
        <Rows look="page" className="w-full max-w-[560px]">
          <ItemRow title="Every morning" hint="Checks the weather in Lisbon" value="8:00" />
          <NavRow title="Last run" value="Today" onClick={nothing} />
        </Rows>
      </Line>
      <Line name="Words that open" nameAtTop><div className="w-full max-w-[330px]"><FoldedWords label="Show the whole report"><p className="mt-2 text-small text-ink-secondary">Three trains leave before noon. The one at 9:10 is the cheapest.</p></FoldedWords></div></Line>
      <Line name="What happened" nameAtTop><Looks className="max-w-[560px]" /></Line>
      <Line name="What happened, narrow" nameAtTop><Looks className="max-w-[330px]" /></Line>
      <Line name="Top of a page beside a chat" nameAtTop>
        <div className="@container grid w-full max-w-[330px] gap-6">
          <SidePageHead title="Trips" about="Pepper looks for a better price every morning." error={null}><Switch aria-label="Trips" checked onCheckedChange={nothing} /></SidePageHead>
          <SidePageHead title="Trips" about="Pepper looks for a better price every morning." error="It wasn’t saved. Try again."><Switch aria-label="Trips, not saved" checked={false} onCheckedChange={nothing} /></SidePageHead>
          <SidePageHead title="A trip without a name" rename={{ label: "Name of the trip", value: trip, maxLength: 80, onChange: setTrip }} about="Next on Friday at 8:00" wide><Button size="row" onClick={nothing}>Look now</Button><Switch aria-label="This trip" checked onCheckedChange={nothing} /></SidePageHead>
        </div>
      </Line>
    </Group>
  );
}

function TripPages() {
  const { at, open } = useSubPage();
  if (at) return <Card><NoteRow>The way back is at the top.</NoteRow></Card>;
  return <Card label="Trips"><NavRow title="Lisbon" hint="Opens a page inside this one" onClick={() => open("lisbon", "Lisbon")} /></Card>;
}

export function Pages() {
  return (
    <Group title="Heads of pages">
      <Line name="With a way back" nameAtTop><div className="w-full max-w-[560px]"><PaneHeader title="Lisbon" onBack={nothing} /><PageIntro>Three days in May, with a seat by the window.</PageIntro></div></Line>
      <Line name="Above a list" nameAtTop><div className="w-full max-w-[560px]"><Heading end="3 trips">This week</Heading></div></Line>
      <Line name="A page with pages" nameAtTop><div className="flex h-60 w-full max-w-[560px] flex-col"><SheetPane title="Trips of Pepper"><TripPages /></SheetPane></div></Line>
    </Group>
  );
}

export function EmptyAndFailed() {
  return (
    <Group title="Empty and failed">
      <Line name="Empty" nameAtTop>
        <EmptyNote className="w-full max-w-[560px]" tako={{ look: "glasses" }} title="No trips yet" action={<Button onClick={nothing}>Plan a trip</Button>}>Pepper keeps every trip you plan here.</EmptyNote>
      </Line>
      <Line name="Empty, a whole phone page" nameAtTop><EmptyNote look="page" tako={{ look: "glasses" }} title="No trips yet" action={<Button look="primary" onClick={nothing}>Plan a trip</Button>}>Pepper keeps every trip you plan here.</EmptyNote></Line>
      <Line name="Empty, with an icon" nameAtTop><EmptyNote icon="plug" title="Nothing connected yet">Apps you connect show here.</EmptyNote></Line>
      <Line name="Empty, beside a chat" nameAtTop><div className="w-full max-w-[330px]"><EmptyNote>Pepper has no files yet.</EmptyNote></div></Line>
      <Line name="Failed" nameAtTop>{inSettings(<Card label="Trips"><LoadFailed askAgain={() => new Promise((done) => setTimeout(done, 1500))}>Couldn’t load your trips.</LoadFailed></Card>)}</Line>
      <Line name="Not saved, under a group" nameAtTop>{inSettings(<Card label="Trips" footnote="Pepper sees only the trips you add here. Everyone else sees none of them." error="It wasn’t saved. Try again."><NavRow title="Lisbon" onClick={nothing} /></Card>)}</Line>
      <Line name="Failed, a whole page" nameAtTop><div className="w-full max-w-[330px]"><PageNotLoaded askAgain={nothing}>Couldn’t load your files.</PageNotLoaded></div></Line>
      <Line name="Not saved" nameAtTop><div className="w-full max-w-[330px]"><Problem>The name is already taken.</Problem></div></Line>
      <Line name="Still loading" nameAtTop>{inSettings(<Card label="Trips"><Waiting /></Card>)}</Line>
      <Line name="Places held for a list" nameAtTop>{inSettings(<Card label="Trips"><ul className="m-0 p-0"><HeldPlaces count={2} twoLines /></ul></Card>)}</Line>
      <Line name="A device is missing" nameAtTop>{inSettings(<Card label="Trips"><MissingDevicesRow devices={[{ id: "example", name: "Office" }]} /></Card>)}</Line>
      <Line name="Its device is off" nameAtTop><Off value><StaysOff>{inSettings(<Card label="Trips"><SwitchRow title="Reminders" checked onChange={nothing} /><ItemRow title="Saved places"><Button size="row" onClick={nothing}>Clear</Button></ItemRow></Card>)}</StaysOff></Off></Line>
      <Line name="Shown from before" nameAtTop>
        {inSettings(<Card label="Trips" action={<NotRefreshed of={{ value: [], failed: true, askAgain: nothing }} />}><NavRow title="Lisbon" onClick={nothing} /></Card>)}
      </Line>
    </Group>
  );
}
