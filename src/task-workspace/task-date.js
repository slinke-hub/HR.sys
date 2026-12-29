// PostgreSQL dates can have extended years or infinity. Task calendars and
// filters use four-digit ISO days, compared without timezone conversion.
function validTaskDay(day) {
 if(typeof day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(day)||day.startsWith('0000'))return false;
 const date=new Date(day+'T12:00:00Z');
 return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===day;
}
