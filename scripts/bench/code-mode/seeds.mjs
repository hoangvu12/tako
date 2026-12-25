const pad = n => String(n).padStart(2, '0');
const count = (n, make) => Array.from({ length: n }, (_, i) => make(i + 1));
const doc = (title, content) => ({ kind: 'doc', title, content });
const chat = (title, ...content) => ({ kind: 'chat', title, content });
const task = (title, content) => ({ kind: 'task', title, content });
const routine = (title, content, time) => ({ kind: 'routine', title, content, time });

export const routeChecks = count(30, n => routine(`Route check ${pad(n)}`, `Check that route ${n} left on time.`, `${pad(5 + n % 12)}:${pad(n)}`));
export const billingChecks = count(12, n => routine(`Billing check ${pad(n)}`, `Compare invoice batch ${n} with the ledger.`, `${pad(6 + n)}:${pad(n * 4)}`));
const goods = ['gloves', 'aprons', 'tape', 'crates', 'labels'];
export const restocks = count(25, n => ({ ...task(`Restock ${goods[n % 5]} (bay ${n})`, `Supplier batch ${400 + n}.\nState: ${n % 3 === 1 ? 'arrived' : 'waiting for the truck'}.`), bay: pad(n), goods: goods[n % 5], arrived: n % 3 === 1 }));
export const deliveryNotes = count(40, n => {
  const forklift = [3, 8, 14, 17, 22, 29, 31, 38].includes(n);
  const depot = ['Harbour', 'Southport', 'Mill Lane'][n % 3];
  return { ...doc(`Delivery note ${pad(n)}`, `Depot: ${depot}\nPallets: ${n % 7 + 2}\nHandling: ${forklift ? 'needs a forklift at the gate' : 'hand trolley is enough'}`), number: pad(n), forklift, depot };
});

const trails = [
  chat('Halden order', 'The Halden order arrived broken.', 'Everything about the refund starts in the document Claim 4471.'),
  doc('Claim 4471', 'Customer: Halden.\nThe carrier side is in the tracked task Carrier dispute K2.'),
  task('Carrier dispute K2', 'Carrier dispute.\nThe carrier agreed. The sum they pay is in the document Terms sheet Ospry.'),
  doc('Terms sheet Ospry', 'Refund for claim 4471: 268 euros.\nWho approves it was settled in our chat Refund rules.'),
  chat('Refund rules', 'From now on the bot whose job title is Freight analyst approves carrier refunds.'),

  routine('Cold room audit', 'Audit the cold room. The time above is out of date: the right one follows from the document Cold room rota.', '04:10'),
  doc('Cold room rota', 'The audit moves with the freezer. See the tracked task Freezer swap.'),
  task('Freezer swap', 'Freezer swap.\nThe swap waits for the engineer; we settled that in our chat Compressor visit.'),
  chat('Compressor visit', 'The engineer comes every week. The agreed slot is in the document Compressor log.'),
  doc('Compressor log', 'Engineer on site from 05:05 to 05:35.\nThe audit starts when the engineer leaves.'),

  doc('Winter opening', 'Plan code: not filled in yet.\nIt starts with our chat Gritter hire.'),
  chat('Gritter hire', 'We hire the gritter again. The deposit is on the tracked task Gritter deposit.'),
  task('Gritter deposit', 'Gritter deposit.\nPaid. The supplier is the second one in the document Winter suppliers.'),
  doc('Winter suppliers', '1. Fenwick, agreed in our chat Fenwick call\n2. Marrow, agreed in our chat Marrow call\n3. Tarn, agreed in our chat Tarn call'),
  chat('Fenwick call', 'Fenwick uses plan code WP-41.'),
  chat('Marrow call', 'Marrow uses plan code WP-83.'),
  chat('Tarn call', 'Tarn uses plan code WP-17.'),

  task('Pallet recount', 'Pallet recount.\nThe first count was wrong. The routine Pallet tally says where the new count is kept.'),
  routine('Pallet tally', 'Tally the pallets and write them where our chat Tally sheets says.', '03:20'),
  chat('Tally sheets', 'Tallies now go in the document for the aisle. The recount was in aisle Juniper.'),
  doc('Aisle Juniper', 'Counted: 340 pallets.\nDamaged ones come off this number: see the tracked task Juniper damage.'),
  doc('Aisle Larch', 'Counted: 512 pallets.'),
  task('Juniper damage', 'Juniper damage.\n24 pallets are damaged and do not count.'),

  chat('Label complaint', 'Customers say the labels peel off. The bot whose job title is Packaging editor looked into it; the findings are in the document named Findings and then that bot’s name.'),
  doc('Findings Flint', 'The glue is wrong. The right glue is on the tracked task Glue trial.'),
  doc('Findings Topaz', 'Freight rates are up. Nothing about labels.'),
  task('Glue trial', 'Glue trial.\nGlue Quillfast held best. The printer it needs is named in the routine Printer warmup.'),
  routine('Printer warmup', 'Warm up printer Osprey 6. Its label size is in our chat Printer setup.', '02:45'),
  chat('Printer setup', 'Osprey 6 takes the 74 mm label.'),

  doc('Fuel ledger', 'Fuel for the week, in litres.\nTotal: open.\nThe van figure is in our chat Van fuel.'),
  chat('Van fuel', 'The vans used 183 litres. The truck figure is on the tracked task Truck fuel.'),
  task('Truck fuel', 'Truck fuel.\nThe trucks used 457 litres. The generator figure is in the document Generator sheet.'),
  doc('Generator sheet', 'The generator used 96 litres.\nA correction to the van figure is in our chat Fuel correction.'),
  chat('Fuel correction', 'The vans used 20 litres more than we wrote down.'),
];

export default { bulk: [...routeChecks, ...billingChecks, ...restocks, ...deliveryNotes], chain: trails };
