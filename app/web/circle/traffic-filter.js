// Be conservative: a small payload, unknown length, UDP packet or connection
// event is not an empty TCP acknowledgement and must stay visible.
export const isAcknowledgement=packet=>packet[4]==='tcp'&&packet[6]===0&&
  packet[8]?.includes('ACK')&&packet[8].every(flag=>flag==='ACK')&&
  !packet[9]?.length&&!packet[10]?.length;
export const isAcknowledgementBurst=burst=>burst.packets.length>0&&burst.packets.every(isAcknowledgement);
