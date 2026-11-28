// A display of Mind Your Own Traffic's saved selection, never a command or audio output.
export function instrumentSelection(context,view){
  const {config,phone,available}=context||{};
  if(!available||config?.schema!=='circle-instruments-v1'||!phone?.admitted||!Number.isInteger(phone.track))return null;
  const assignment=config.assignments?.[phone.track];
  if(!assignment)return null;
  let id=assignment,service=null;
  if(assignment==='auto'){
    if(!view)return null;
    const app=config.apps?.find(a=>a.name===view.primary);
    id=app?.instrument??'neutral';service=app?.name??null;
  }
  const name=config.names?.[id];
  return typeof name==='string'&&name.length>0&&name.length<=80?{id,name,service,automatic:assignment==='auto'}:null;
}
