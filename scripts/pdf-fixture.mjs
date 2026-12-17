// 只生成测试用的 ASCII 文字页。空字符串对应一张空白页，三个浏览器使用同一份字节。
export function testPdf(...pages) {
  const kids=pages.map((_,i)=>(4+i*2)+" 0 R");
  const objects=["<</Type/Catalog/Pages 2 0 R>>",
    "<</Type/Pages/Kids["+kids.join(" ")+"]/Count "+pages.length+">>",
    "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>"];
  for(const page of pages){
    if(/[^\x20-\x7e\n]/.test(page))throw new Error("测试 PDF 只支持 ASCII");
    const lines=page.split("\n").map(line=>"("+line.replace(/[()\\]/g,"\\$&")+") Tj T*");
    const stream="BT /F1 13 Tf 23 TL 50 780 Td "+lines.join(" ")+" ET";
    objects.push("<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 3 0 R>>>>/Contents "+(objects.length+2)+" 0 R>>",
      "<</Length "+stream.length+">>\nstream\n"+stream+"\nendstream");
  }
  const size=objects.length+1;
  let data="%PDF-1.4\n",xref="xref\n0 "+size+"\n0000000000 65535 f \n";
  objects.forEach((object,i)=>{
    xref+=String(data.length).padStart(10,"0")+" 00000 n \n";
    data+=(i+1)+" 0 obj\n"+object+"\nendobj\n";
  });
  return Buffer.from(data+xref+"trailer\n<</Size "+size+"/Root 1 0 R>>\nstartxref\n"+data.length+"\n%%EOF\n");
}
