-- Keep V2 completion, comments and the existing retry receipt in one transaction.
do $migration$
declare
 src text:=pg_get_functiondef('tm2_web.v2(text,jsonb)'::regprocedure);
 anchor text:=$sql$perform public.change_task_status(k,draft->>'status');$sql$;
 guard text:=$sql$if draft->>'status'='completed' then
     declare note jsonb:=case when op='move' then item->'summary' else draft->'summary' end;
     begin
       if jsonb_typeof(note) is distinct from 'string' or length(note#>>'{}') not between 1 and 800
         or not (translate(note#>>'{}',chr(8203)||chr(8206)||chr(8207)||chr(65279)||chr(160),'') ~ '[^[:space:]]') then raise invalid_parameter_value; end if;
       perform public.add_task_comment(k,trim(note#>>'{}'));
     end;
   end if;
   $sql$;
begin
 if (select md5(prosrc) from pg_proc where oid='tm2_web.v2(text,jsonb)'::regprocedure)<>'1dcc0b2c756a04c9ca5fc530413f498b'
 or cardinality(string_to_array(src,anchor))<>3 then raise exception 'Unexpected V2 task handler'; end if;
 execute replace(src,anchor,guard||anchor);
end $migration$;
