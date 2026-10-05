const norm=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
export function clinicalAdviceRequest(message:string){
 const s=norm(message);
 return /(?:posso|devo|preciso|qual|que|como|sugere|recomenda|indica|receite|prescreva).{0,60}(?:tomar|remedio|medicamento|dose|dosagem|tratamento|tratar|cirurgia|diagnostico|fazer|aliviar|curar)|(?:isso e|pode ser|o que tenho|e grave|e normal)/.test(s);
}
export function spontaneousReport(message:string):string|undefined {
 const s=norm(message);
 if(clinicalAdviceRequest(message))return undefined;
 if(!/\b(?:estou|to|tenho|sinto|meu filho|minha filha)\b/.test(s)||!/\b(?:dor|doendo|fratur\w*|sangramento|inchaco|infeccao|sintoma\w*|lesao|bruxismo|atm|mandibula|maxilar|dente)\b/.test(s))return undefined;
 const chars=Array.from(message.trim().slice(0,800));
 while(new TextEncoder().encode(chars.join('')).length>900)chars.pop();
 return chars.join('');
}
export function administrativeClinicalQuestion(message:string){
 const s=norm(message);
 return !clinicalAdviceRequest(message)&&/(?:atende|atendem|atendimento).*(?:pediatr|infantil|crianca)|(?:pediatr|infantil|crianca).*atend/.test(s);
}
