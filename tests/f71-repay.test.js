// F-71: repaying a draw. Pure logic only (no Firestore); the transaction itself follows the same pattern as the refund tests in phase2.test.js.
import {describe,it,expect} from 'vitest';
import {FUNDED,post,repayCheck,drawLeft,drawsToRepay,drawsNotToRepay,refundCheck,verifyFund,repaymentLedgerId} from '../src/lib/funds';

const draw=(o={})=>({id:'draw-d1',amount:50000,categoryId:FUNDED,fundId:'savings',bucket:'s-emg',tag:'Medical',deleted:false,rev:0,...o});

describe('F-71 repayCheck',()=>{
  it('accepts a partial repayment and reports what is left',()=>{
    expect(repayCheck(draw(),20000)).toEqual({repaid:20000,left:30000,full:false});
  });
  it('accepts the final repayment and marks the draw fully repaid',()=>{
    expect(repayCheck(draw({repaid:20000}),30000)).toEqual({repaid:50000,left:0,full:true});
  });
  it('rejects more than is still to repay, counting earlier repayments and refunds',()=>{
    expect(()=>repayCheck(draw({repaid:20000,refunded:10000}),20001)).toThrow('Only 20000 is still to repay');
    expect(drawLeft(draw({repaid:20000,refunded:10000}))).toBe(20000);
  });
  it('rejects zero, negative and fractional amounts',()=>{
    for(const a of [0,-5,10.5,NaN])expect(()=>repayCheck(draw(),a)).toThrow('Enter a repayment amount');
  });
  it('rejects a reversed draw, a missing draw and an expense that is not a fund draw',()=>{
    expect(()=>repayCheck(draw({deleted:true}),100)).toThrow('reversed');
    expect(()=>repayCheck(null,100)).toThrow('reversed');
    expect(()=>repayCheck({id:'x',amount:900,categoryId:'food'},100)).toThrow('Only a draw from a fund');
  });
  it('rejects draws that paid for a material, sinking item, lease or status change',()=>{
    for(const extra of [{materialId:'m1'},{sinkingId:'s1'},{leaseId:'l1'},{setStatus:'purchased'}])
      expect(()=>repayCheck(draw(extra),100)).toThrow('Reverse it instead');
  });
  it('uses a stable ledger id so a retry cannot post twice',()=>{
    expect(repaymentLedgerId('abc')).toBe('rp-abc');
  });
});

describe('F-71 interaction with refunds',()=>{
  it('a refund cannot take back money that was already repaid',()=>{
    expect(()=>refundCheck(draw({repaid:40000}),10001)).toThrow('Only 10000 is left to refund');
    expect(refundCheck(draw({repaid:40000}),10000).full).toBe(true);
  });
  it('refund behaviour is unchanged when nothing was repaid',()=>{
    expect(refundCheck(draw({refunded:1000}),500)).toEqual({refunded:1500,left:48500,full:false});
  });
});

describe('F-71 fund balance',()=>{
  it('a draw followed by a full repayment leaves the fund and its bucket where they started',()=>{
    let f={balance:100000,buckets:{'s-emg':60000,'s-gen':40000}};
    f=post(f,{amount:-50000,bucket:'s-emg'});
    expect(f.balance).toBe(50000);
    f=post(f,{amount:50000,bucket:'s-emg'});
    expect(f).toEqual({balance:100000,buckets:{'s-emg':60000,'s-gen':40000}});
  });
  it('the ledger still adds up to the stored balance after a repayment',()=>{
    const entries=[
      {id:'opening-s-emg',type:'opening',amount:60000,bucket:'s-emg',seq:1},
      {id:'w-d1',type:'withdrawal',amount:-50000,bucket:'s-emg',seq:2,expenseId:'draw-d1'},
      {id:'rp-r1',type:'repayment',of:'withdrawal',amount:20000,bucket:'s-emg',seq:3,expenseId:'draw-d1'},
    ];
    expect(verifyFund({balance:30000,buckets:{'s-emg':30000}},entries).ok).toBe(true);
  });
});

describe('F-71 drawsToRepay (from the fund ledger)',()=>{
  const w=(id,amount,date='2026-12-01')=>({id:`w-${id}`,type:'withdrawal',amount:-amount,date,reason:`Draw ${id}`,expenseId:`draw-${id}`});
  it('lists an unpaid draw with what was drawn and what is left',()=>{
    const r=drawsToRepay([w('a',50000)]);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({id:'w-a',drawn:50000,left:50000,expenseId:'draw-a'});
  });
  it('subtracts repayments and refunds of the same draw only',()=>{
    const r=drawsToRepay([w('a',50000),w('b',9000),
      {id:'rp-1',type:'repayment',amount:20000,expenseId:'draw-a'},
      {id:'rf-1',type:'refund',amount:5000,expenseId:'draw-a'}]);
    expect(r.find(x=>x.id==='w-a').left).toBe(25000);
    expect(r.find(x=>x.id==='w-b').left).toBe(9000);
  });
  it('drops fully repaid and reversed draws',()=>{
    const r=drawsToRepay([w('a',50000),w('b',9000),w('c',700),
      {id:'rp-1',type:'repayment',amount:50000,expenseId:'draw-a'},
      {id:'r-draw-b-1',type:'reversal',of:'withdrawal',amount:9000,reverses:'w-b'}]);
    expect(r.map(x=>x.id)).toEqual(['w-c']);
  });
  it('shows the newest draw first and copes with an empty ledger',()=>{
    expect(drawsToRepay([w('a',1000,'2026-11-01'),w('b',1000,'2026-12-05')]).map(x=>x.id)).toEqual(['w-b','w-a']);
    expect(drawsToRepay([])).toEqual([]);
    expect(drawsToRepay(undefined)).toEqual([]);
  });
  it('tracks only draws marked "to repay", but keeps older draws that have no flag',()=>{
    const marked={...w('a',5000),toRepay:true},unmarked={...w('b',7000),toRepay:false},legacy=w('c',900);
    expect(drawsToRepay([marked,unmarked,legacy]).map(x=>x.id)).toEqual(['w-a','w-c']);
    expect(drawsNotToRepay([marked,unmarked,legacy]).map(x=>x.id)).toEqual(['w-b']);
  });
});
