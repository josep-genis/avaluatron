# Accés de desenvolupament

L’accés de desenvolupament deixa veure totes les pantalles i editar rúbriques, notes i seguiments en la sessió del compte marcat. També obre la secció **Administració**, on es creen els centres i les competències del banc. No autoritza pujar dades d’alumnat al núvol.

Per crear un centre, torna a executar [supabase/institutional-schema.sql](supabase/institutional-schema.sql). La funció nova només accepta un compte de desenvolupament i demana el correu del compte que gestionarà el centre.

La marca viu a `app_metadata` del compte. El navegador no la pot escriure. No la posis a `user_metadata`: qualsevol persona amb sessió pot modificar aquest camp.

## Activar un compte

1. Entra al projecte de Supabase amb el compte propietari.
2. Obre **SQL Editor**.
3. Executa aquesta consulta i substitueix el correu pel del desenvolupador. La consulta afegeix la marca i conserva la resta de `app_metadata`, inclòs el proveïdor d’accés.

```sql
update auth.users
set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"avaluatro_dev": true}'::jsonb
where email = 'desenvolupador@example.com';
```

4. Comprova que la fila s’ha actualitzat:

```sql
select email, raw_app_meta_data
from auth.users
where email = 'desenvolupador@example.com';
```

El resultat ha d’incloure `"avaluatro_dev": true`. El valor ha de ser el booleà `true`, no el text `"true"`.

5. A l’aplicació, inicia sessió amb aquest compte des del botó del núvol. Si ja hi havia sessió, recarrega la pàgina. L’aplicació demana el compte a Supabase i, si la marca hi és, obre la vista i l’edició completes.

Cal connexió en el moment de comprovar el compte. En mode local, sense sessió, l’accés de desenvolupament queda tancat.

## Treure l’accés

```sql
update auth.users
set raw_app_meta_data = raw_app_meta_data - 'avaluatro_dev'
where email = 'desenvolupador@example.com';
```

Després, recarrega l’aplicació o torna a iniciar sessió. En tornar al mode local, la marca també es tanca.

## Què no cal fer

- No afegeixis cap taula ni executis `supabase/schema.sql` només per aquesta marca.
- No posis la clau secreta ni `service_role` a `js/supabase-config.js` ni al navegador.
- No facis servir `?dev=1` ni l’antic interruptor del perfil: ja no activen res.
