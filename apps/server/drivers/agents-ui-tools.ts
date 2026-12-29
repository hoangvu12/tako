import { CARD_IS_FOR } from "../../../packages/shared/ask-question.ts";

export const UI_TOOL_DEFINITIONS = [
  {
    name: "show_ui",
    description:
      `Show a UI card in this chat, for what words and a few options can't do: ${CARD_IS_FOR}. A plain question, with a few options or their own words, goes in your question tool (without one, a lone ChoicePicker here), data to read in a markdown table, a game or app in show_html. Ask only what you cannot find or sensibly default; to change something that exists, fill the card in with how it is now.` +
      " A GitHub pull request link alone on its line already shows as a card with its state, so send the link. `components` are A2UI v1.0 components, drawn top to bottom, e.g. [{component:\"Text\",text:\"#### Table for 2, Friday\"},{component:\"DateTimeInput\",label:\"Time\",enableTime:true,value:\"19:30\"},{component:\"Button\",text:\"Book it\",variant:\"primary\"}]. A child is a component or the id of one; give an id to what you will change. Components: Text{text,variant?:\"caption\"}, Image|Video|AudioPlayer{url}, Icon{name:lucide}, Row|Column|List|Carousel{children}, Card{child}, Tabs{tabs:[{title,child}]}, Divider, Modal{trigger:Button,content}, Button{text,variant?:\"primary\"|\"borderless\" (beside a primary one: a way out like Not now, sends only its words),action?:{event:{name,context?}}}, Badge{text,color?}, Progress{value 0-1}, Markdown{text}, CodeBlock{code,language?}, Table{columns:[{header,field}],rows}, Chart{type:\"bar\"|\"line\"|\"area\"|\"pie\",data,xField,series:[{field,label?}],stacked? for bars}; inputs {label,value?}, where value is what it starts with, or {\"@path\":\"/x\"} to share it with other components: TextField{variant?:\"longText\"|\"number\"}, CheckBox, ChoicePicker{options:[text or {label,value,description?}],variant?:\"multipleSelection\",displayStyle?:\"chips\"} (one choice, not as chips, also takes their own words unless allowOther:false; alone on a card without a Button, one tap sends it), Slider{min,max}, DateTimeInput{enableDate?,enableTime?}, NumberStepper{min?,max?}, DayPicker (days of the week, mon to sun). Card data takes whole A2UI `messages` in place of components: createSurface{dataModel}, updateComponents{components}, updateDataModel{path?,value}; a value reads it as {\"@path\":\"/x\"} or calls {\"@call\":name,args}: an A2UI basic function, or filter{array,field,operator:\"equals\"|\"notEquals\"|\"contains\",value} narrowing rows live. children:{componentId,path:\"/items\"} repeats per item; paths without a leading / read the item. A Button's @checks:[{condition,message}] stop a send that fails. A tap arrives as the person's next message, their own request: the button's words, then what they entered, with its context, and all card data if createSurface had sendDataModel:true. The card then folds until you change it; keepsOpen:true on a Button leaves it open. Returns the card id. To change it, call with card_id and only what changed, by id. done:true makes it a read-only record; messages [{deleteSurface:{}}] with card_id takes it back. At most 250 components. Never ask for passwords here: request_credential does that.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        components: { type: "array", items: { type: "object", additionalProperties: true }, description: "The card's components; with card_id, only new and changed ones, by id; leave out value to keep what was entered." },
        messages: { type: "array", items: { type: "object", additionalProperties: true }, description: "In place of components: A2UI v1.0 messages; version, surfaceId and catalogId are optional." },
        card_id: { type: "string", description: "The id show_ui returned, to change, finish or delete that card." },
        done: { type: "boolean", description: "true finishes the card: read-only from now on." },
      },
    },
  },
];
