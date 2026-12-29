export const UI_TOOL_DEFINITIONS = [
  {
    name: "show_ui",
    description:
      "Show a UI card in this chat: an interface the person uses and you keep updating, like a booking form, a filtered dashboard, a checklist or a picker. A quick question goes in show_widget, data to read in a markdown table, a game or app in show_html. A GitHub pull request link alone on its line already shows as a card with its state, so send the link. `components` are A2UI v1.0 components, drawn top to bottom, e.g. [{component:\"Text\",text:\"#### Table for 2, Friday\"},{component:\"DateTimeInput\",label:\"Time\",enableTime:true,value:\"19:30\"},{component:\"Button\",text:\"Book it\",variant:\"primary\"}]. A child is a component or the id of one; give an id to what you will change. Components: Text{text,variant?:\"caption\"}, Image|Video|AudioPlayer{url}, Icon{name:lucide}, Row|Column|List|Carousel{children}, Card{child}, Tabs{tabs:[{title,child}]}, Divider, Modal{trigger:Button,content}, Button{text,variant?:\"primary\"|\"borderless\",action?:{event:{name,context?}}}, Badge{text,color?}, Progress{value 0-1}, Markdown{text}, CodeBlock{code,language?}, Table{columns:[{header,field}],rows}, Chart{type:\"bar\"|\"line\"|\"area\"|\"pie\",data,xField,series:[{field,label?}]}; inputs {label,value?}, where value is what it starts with, or {\"@path\":\"/x\"} to share it with other components: TextField{variant?:\"longText\"|\"number\"}, CheckBox, ChoicePicker{options:[text or {label,value}],variant?:\"multipleSelection\",displayStyle?:\"chips\"}, Slider{min,max}, DateTimeInput{enableDate?,enableTime?}, NumberStepper{min?,max?}. Card data takes whole A2UI `messages` in place of components: createSurface{dataModel}, updateComponents{components}, updateDataModel{path?,value}; a value reads it as {\"@path\":\"/x\"} or calls {\"@call\":name,args}: an A2UI basic function, or filter{array,field,operator:\"equals\"|\"notEquals\"|\"contains\",value} narrowing rows live. children:{componentId,path:\"/items\"} repeats per item; paths without a leading / read the item. A Button's @checks:[{condition,message}] stop a send that fails. A tap arrives as the person's next message, their own request in the button's words, with its context, and all card data if createSurface had sendDataModel:true. Returns the card id. To change it, call with card_id and only what changed, by id. done:true makes it a read-only record; messages [{deleteSurface:{}}] with card_id takes it back. At most 250 components, no passwords.",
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
