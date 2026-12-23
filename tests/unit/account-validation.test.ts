import { describe, expect, it } from 'vitest';
import { normalizeEgyptianPhone, parseProfilePatch, parseAddressCreate, parseAddressPatch, validateAddressId, parseDeletionRequest } from '@/lib/account-validation';

describe('P1 account validation',()=>{
  it('normalizes supported Egyptian numbers and permits clearing',()=>{
    expect(normalizeEgyptianPhone('+20 1012345678')).toBe('01012345678');
    expect(normalizeEgyptianPhone('00201212345678')).toBe('01212345678');
    expect(normalizeEgyptianPhone('011-12345678')).toBe('01112345678');
    expect(normalizeEgyptianPhone(null)).toBeNull();
  });
  it('rejects malformed or nonmobile phone inputs',()=>{for(const x of ['01123','01412345678','+11234567890','',123,'010123456789'])expect(()=>normalizeEgyptianPhone(x)).toThrow();});
  it('allows bounded profile changes only',()=>{
    expect(parseProfilePatch({displayName:'  User  ',phone:null})).toEqual({displayName:'User',phone:null});
    for(const x of [{uid:'other'},{role:'admin'},{email:'x@example.test'},{emailVerified:true},{},[],{displayName:' '},{displayName:'x'.repeat(81)}])expect(()=>parseProfilePatch(x)).toThrow();
  });
  const full={label:' Home ',city:'ملوي',area:'Area',street:'Street'};
  it('normalizes city and fills address defaults',()=>expect(parseAddressCreate(full)).toEqual({label:'Home',city:'Mallawi',area:'Area',street:'Street',notes:'',isDefault:false}));
  it('rejects other cities, address overposting and invalid defaults',()=>{for(const x of [{...full,city:'Cairo'},{...full,uid:'other'},{...full,label:' '},{...full,isDefault:'true'},{...full,notes:'x'.repeat(301)}])expect(()=>parseAddressCreate(x)).toThrow();});
  it('allows partial fields without overwriting others',()=>expect(parseAddressPatch({city:'Mallawi',notes:'',isDefault:true})).toEqual({city:'Mallawi',notes:'',isDefault:true}));
  it('rejects unsafe address IDs or empty/malicious patches',()=>{
    expect(validateAddressId('A_b-123')).toBe('A_b-123');for(const id of ['','a/b','..','a%2fb'])expect(()=>validateAddressId(id)).toThrow();
    for(const x of [{},{role:'admin'},{isDefault:null}])expect(()=>parseAddressPatch(x)).toThrow();
  });
  it('allows only an empty deletion request body',()=>{expect(()=>parseDeletionRequest({})).not.toThrow();expect(()=>parseDeletionRequest({uid:'other'})).toThrow();});
});
