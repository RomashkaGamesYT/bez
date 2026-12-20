// Isolated preview. Demo requests never reach the mail server.
function createDemo() {
  const me = {
    handle: "rskvd",
    email: "demo@example.org",
    direct: 1,
    random: 0,
  };
  const messages = new Map();
  const mail = [
    [
      "Ты сегодня в наушниках был?",
      "Хотел поздороваться у перехода, а ты так быстро прошёл мимо. Что слушал?",
      0,
      8,
    ],
    [
      "Место, куда хочется вернуться",
      "Если бы можно было прямо сейчас сесть в поезд и уехать куда угодно, куда бы ты поехал?",
      1,
      53,
    ],
    [
      "Маленькое спасибо",
      "Ты однажды скинул мне свой плейлист. Я до сих пор включаю его по утрам.",
      2,
      126,
    ],
    [
      "Письмо из другого города",
      "У нас уже темно, и из окна видно только одну вывеску круглосуточной пекарни. А что видно у тебя?",
      3,
      1455,
    ],
    [
      "Про ту самую прогулку",
      "Помнишь, как мы свернули не туда и случайно нашли озеро за лесом?",
      4,
      1610,
    ],
    [
      "Плёнку проявили!",
      "Тот кадр с закатом всё-таки получился. Даже лучше, чем я думал.",
      5,
      2940,
    ],
    [
      "Один вопрос",
      "Какую песню ты бы хотел услышать в первый раз ещё раз?",
      1,
      3310,
    ],
    [
      "До весны",
      "Давай перечитаем это письмо в марте. Интересно, сколько всего изменится.",
      0,
      4020,
    ],
  ].map(([subject, body, stamp, age], i) => {
    const time = Date.now() - age * 60000,
      id = String(i + 1),
      mine = i === 6;
    const letters = [{ mine, body, time }];
    if (i === 3)
      letters.unshift({ mine: true, body: "Уже вечер?", time: time - 3600000 });
    messages.set(id, letters);
    return {
      id,
      subject,
      stamp,
      body,
      time,
      mine,
      inbox: !mine,
      sent: mine || i === 3,
      unread: i < 3,
      star: i === 1 || i === 4,
    };
  });
  let drafts = [
      {
        id: "d1",
        subject: "На выходные",
        to: "friend",
        body: "У меня появилась идея",
        stamp: 4,
        time: Date.now(),
        draft: true,
      },
    ],
    blocks = [];
  return (action, p) => {
    const m = mail.find((x) => x.id === p.id),
      time = Date.now(),
      id = String(time);
    const drop = () => {
      drafts = drafts.filter((x) => x.id !== (p.draft || p.id));
    };
    const letter = { body: p.body, time, mine: true };
    switch (action) {
      case "state":
        return structuredClone({
          me,
          mail: mail.filter((x) => !x.hidden),
          drafts,
          blocks,
        });
      case "read":
        m.unread = false;
        return { letters: messages.get(p.id) };
      case "star":
        m.star = !m.star;
        break;
      case "hide":
        m.hidden = p.hidden;
        break;
      case "block":
        if (!blocks.some((x) => x.id === p.id)) blocks.push({ id: p.id });
        break;
      case "unblock":
        blocks = blocks.filter((x) => x.id !== p.id);
        break;
      case "settings":
        Object.assign(me, p);
        break;
      case "discard":
        drop();
        break;
      case "draft":
        drop();
        drafts.unshift({ ...p, id, time, draft: true });
        break;
      case "reply":
        if (blocks.some((x) => x.id === p.id)) throw Error("Диалог недоступен");
        messages.get(p.id).push(letter);
        mail.splice(mail.indexOf(m), 1);
        mail.unshift(Object.assign(m, letter, { sent: true }));
        break;
      case "send":
        drop();
        mail.unshift({
          ...letter,
          id,
          subject: p.subject || "Без темы",
          stamp: p.stamp,
          sent: true,
        });
        messages.set(id, [letter]);
        break;
    }
    return { id };
  };
}
