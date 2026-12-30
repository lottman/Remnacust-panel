// The timestamp must advance on a profile change, not on every subscription GET.
// Shared Redis state keeps API workers from independently reimporting that profile.
export const ROUTING_PROFILE_REVISION_SCRIPT = `
local raw=redis.call('GET',KEYS[1])
local old=nil
if raw then
 local ok,value=pcall(cjson.decode,raw)
 if ok and type(value)=='table' and type(value.fingerprint)=='string' and #value.fingerprint==64 and not value.fingerprint:find('[^a-f0-9]') and type(value.revision)=='number' and value.revision>=0 and value.revision<1000000000000 and value.revision==math.floor(value.revision) then old=value end
end
local retiring=ARGV[3]=='retire'
if retiring and (not old or (old.fingerprint==ARGV[1] and not old.retired)) then return -1 end
local same=old and old.fingerprint==ARGV[1] and (retiring or not old.retired)
local notice=ARGV[3]=='notify' and ARGV[4] and #ARGV[4]==64
if same and not notice then
 redis.call('EXPIRE',KEYS[1],7776000)
 return old.revision
end
local revision=same and old.revision or math.max(tonumber(redis.call('TIME')[1]),tonumber(ARGV[2]),old and old.revision+1 or 0)
local data={fingerprint=ARGV[1],revision=revision,retired=retiring}
local show=ARGV[3]=='notify'
if old and not old.retired and not retiring then
 data.dat=old.dat
 data.viewers=old.viewers
end
if notice then
 local viewers={}
 if data.dat==ARGV[4] and type(data.viewers)=='table' then
  viewers=data.viewers
 elseif same and old.notice and not data.dat and ARGV[5]=='shared' then
  viewers={'shared'}
 end
 for _,viewer in ipairs(viewers) do
  if viewer==ARGV[5] then show=false break end
 end
 if show then
  if #viewers>=32 then table.remove(viewers,1) end
  table.insert(viewers,ARGV[5])
 end
 data.dat=ARGV[4]
 data.viewers=viewers
 if same and not show and old.dat then
  redis.call('EXPIRE',KEYS[1],7776000)
  return revision
 end
end
redis.call('SET',KEYS[1],cjson.encode(data),'EX',7776000)
if show then return {revision} end
return revision
`;
