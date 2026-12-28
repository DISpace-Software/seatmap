export function SectionLinks({ links }) {
  return <div className="section-links">
    {links.map(([id,label,state])=><button type="button" key={id} aria-controls={id} onClick={()=>{
      const target = document.getElementById(id);
      target?.focus({preventScroll:true});
      target?.scrollIntoView({block:'start'});
    }}>
      <span>{label}{state && <small>{state}</small>}</span><span aria-hidden="true">↓</span>
    </button>)}
  </div>;
}
