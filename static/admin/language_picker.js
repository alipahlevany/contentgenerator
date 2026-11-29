(() => {
  'use strict';
  document.querySelectorAll('select.cg-language-select').forEach(select => {
    const panel = document.createElement('section'); panel.className = 'language-picker';
    const heading = document.createElement('div'); heading.className = 'language-picker-heading';
    const title = document.createElement('strong'); title.textContent = 'Language library';
    const count = document.createElement('span'); count.setAttribute('aria-live','polite');
    heading.append(title,count);
    const search = document.createElement('input'); search.type='search'; search.placeholder='Find a language…'; search.setAttribute('aria-label','Find a language');
    const list = document.createElement('div'); list.className='language-picker-options';
    const update = () => { count.textContent = select.selectedOptions.length ? `${select.selectedOptions.length} selected` : 'All active languages'; };
    Array.from(select.options).forEach(option => {
      const label=document.createElement('label'); const input=document.createElement('input'); input.type='checkbox'; input.checked=option.selected;
      const name=document.createElement('span'); name.textContent=option.textContent;
      input.addEventListener('change',()=>{option.selected=input.checked;select.dispatchEvent(new Event('change',{bubbles:true}));update();});
      label.append(input,name); list.append(label);
    });
    search.addEventListener('input',()=>{Array.from(list.children).forEach(label=>{label.hidden=!label.textContent.toLowerCase().includes(search.value.toLowerCase());});});
    panel.append(heading,search,list); select.after(panel); select.hidden=true; update();
  });
})();
