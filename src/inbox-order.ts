/** UUIDv7 input IDs preserve the typing order when parallel HTTP requests arrive out of order.
 * Legacy IDs retain their arrival positions. This order never authorizes an action or sets a date.
 */
export function orderInboxMessages<T extends {id:string}>(rows:T[]):T[]{
 const result=[...rows],positions:number[]=[],ordered:T[]=[];
 for(let i=0;i<rows.length;i++)if(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(rows[i]!.id)){positions.push(i);ordered.push(rows[i]!);}
 ordered.sort((a,b)=>a.id.toLowerCase().localeCompare(b.id.toLowerCase()));
 positions.forEach((index,i)=>{result[index]=ordered[i]!;});return result;
}
