/* Shared wardrobe SVG layers used by both the in-app Rumi and Android floating renderer. */
(function(global){
'use strict';
  function svg(w){w=w||{};let out='';
    if(w.outfit==='hoodie')out+='<path d="M58 116Q100 99 142 116L160 168Q100 185 40 168Z" fill="#b9a4e8" stroke="#6b463f" stroke-width="3"/><path d="M81 121Q100 145 119 121M100 137v25" fill="none" stroke="#6b463f" stroke-width="2.5"/>';
    if(w.outfit==='sweater')out+='<path d="M49 118Q100 102 151 118L158 166Q100 180 42 166Z" fill="#e9a7bd" stroke="#6b463f" stroke-width="3"/><path d="M51 137h98M51 145h98" stroke="#fff2f3" stroke-width="3" opacity=".8"/>';
    if(w.outfit==='dress')out+='<path d="M77 113Q100 123 123 113L151 169Q100 187 49 169Z" fill="#f4b7c9" stroke="#6b463f" stroke-width="3"/><path d="M85 121l15 10 15-10" fill="none" stroke="#fff" stroke-width="3"/>';
    if(w.outfit==='pajamas')out+='<path d="M55 117Q100 104 145 117L155 168Q100 182 45 168Z" fill="#a9c8e9" stroke="#6b463f" stroke-width="3"/><g fill="#fff"><circle cx="76" cy="143" r="3"/><circle cx="100" cy="151" r="3"/><circle cx="124" cy="140" r="3"/></g>';
    if(w.headwear==='beanie')out+='<path d="M43 70Q48 24 100 23Q152 24 157 70Q100 59 43 70Z" fill="#e99ab5" stroke="#6b463f" stroke-width="3"/><path d="M45 66Q100 57 155 66L153 78Q100 69 47 78Z" fill="#f8c7d8" stroke="#6b463f" stroke-width="2"/><circle cx="100" cy="23" r="7" fill="#fff0f5" stroke="#6b463f" stroke-width="2"/>';
    if(w.headwear==='cap')out+='<path d="M48 67Q56 30 101 31Q139 31 151 65L112 68Q77 58 48 67Z" fill="#8fb9dc" stroke="#6b463f" stroke-width="3"/><path d="M105 62Q146 59 165 73Q139 83 107 72Z" fill="#6f9fc7" stroke="#6b463f" stroke-width="2"/>';
    if(w.headwear==='bucket')out+='<path d="M48 65Q52 29 100 29Q148 29 152 65L166 76Q100 91 34 76Z" fill="#e8c6a4" stroke="#6b463f" stroke-width="3"/><path d="M53 61h94" stroke="#fff1d9" stroke-width="5"/>';
    if(w.glasses==='round')out+='<g fill="none" stroke="#6b463f" stroke-width="4"><circle cx="73" cy="111" r="13"/><circle cx="127" cy="111" r="13"/><path d="M86 109q14-8 28 0"/></g>';
    if(w.glasses==='square')out+='<g fill="none" stroke="#6b463f" stroke-width="4"><rect x="57" y="98" width="32" height="25" rx="5"/><rect x="111" y="98" width="32" height="25" rx="5"/><path d="M89 108h22"/></g>';
    if(w.glasses==='shades')out+='<g fill="#473d55" stroke="#6b463f" stroke-width="3"><rect x="56" y="100" width="34" height="22" rx="8"/><rect x="110" y="100" width="34" height="22" rx="8"/><path d="M90 108h20"/></g>';
    if(w.neck==='scarf')out+='<path d="M67 145Q100 158 133 145L129 158Q100 170 71 158Z" fill="#e78da9" stroke="#6b463f" stroke-width="2.5"/><path d="M120 155l12 24-14-4-6-17Z" fill="#e78da9" stroke="#6b463f" stroke-width="2"/>';
    if(w.neck==='bow')out+='<g stroke="#6b463f" stroke-width="2"><path d="M96 145Q75 126 67 144Q72 160 98 151Z" fill="#f08eae"/><path d="M104 145Q125 126 133 144Q128 160 102 151Z" fill="#f08eae"/><circle cx="100" cy="148" r="6" fill="#f6bfd1"/></g>';
    if(w.neck==='bandana')out+='<path d="M70 143Q100 156 130 143L100 178Z" fill="#9fc7df" stroke="#6b463f" stroke-width="2.5"/>';
    if(w.headphones==='headphones'||w.headphones==='gaming')out+='<path d="M43 102V83Q43 42 100 42Q157 42 157 83V102" fill="none" stroke="'+(w.headphones==='gaming'?'#8e7ad0':'#6b463f')+'" stroke-width="9" stroke-linecap="round"/><rect x="34" y="91" width="18" height="35" rx="8" fill="#d5b9ed" stroke="#6b463f" stroke-width="2"/><rect x="148" y="91" width="18" height="35" rx="8" fill="#d5b9ed" stroke="#6b463f" stroke-width="2"/>';
    if(w.hairpin==='clip')out+='<g stroke="#6b463f" stroke-width="2"><path d="M130 65l18 8M128 72l18 8" stroke="#e98eaa" stroke-width="5" stroke-linecap="round"/></g>';
    if(w.hairpin==='ribbon')out+='<path d="M133 64Q119 48 115 62Q117 74 135 69Q151 51 153 65Q150 78 135 70Z" fill="#e98eaa" stroke="#6b463f" stroke-width="2"/>';
    if(w.hairpin==='star')out+='<path d="M137 55l5 10 11 2-8 7 2 11-10-5-10 5 2-11-8-7 11-2Z" fill="#ffe08a" stroke="#6b463f" stroke-width="2"/>';
    return out;
  }

global.RumiWardrobeArt={svg};
})(typeof window!=='undefined'?window:globalThis);
