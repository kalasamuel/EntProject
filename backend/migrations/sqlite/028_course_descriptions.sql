-- Plain descriptions for the public course list, matching the lessons in
-- backend/content.
UPDATE courses SET description='For anyone who is new to computers or only uses a phone for calls and SMS. You will learn the parts of a computer, how to switch it on and off safely, how to use a mouse and keyboard, and how to find your way around the apps and settings on a smartphone.',
  learning_objectives='["Name the main parts of a computer and what each one does", "Switch a computer on and off without losing work", "Use a mouse and keyboard to open programs and type", "Find apps, change settings and free up storage on a smartphone"]',
  estimated_duration='About 5 weeks, one lesson a week', target_audience='Adults and young people new to digital tools', updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE ownership_type='platform' AND title='Digital Foundations';

UPDATE courses SET description='Stop losing your documents. You will learn how files and folders work, how to name and save your work so you can find it again, and how to write a letter in Microsoft Word and keep simple records in Microsoft Excel.',
  learning_objectives='["Explain what files and folders are", "Create, rename and organise folders", "Save a file and find it again later", "Write, format and save a document in Microsoft Word", "Enter figures and add them up in a Microsoft Excel spreadsheet"]',
  estimated_duration='About 5 weeks, one lesson a week', target_audience='Adults and young people new to digital tools', updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE ownership_type='platform' AND title='Files and Productivity';

UPDATE courses SET description='Use the internet with confidence. You will learn to search for information and tell a reliable source from a rumour, set up an email account, send an email with an attachment, and use WhatsApp and other messaging apps politely.',
  learning_objectives='["Search the web and judge whether a source can be trusted", "Create an email account and keep its password safe", "Write an email and attach a file", "Follow good manners in messaging apps and group chats"]',
  estimated_duration='About 5 weeks, one lesson a week', target_audience='Adults and young people new to digital tools', updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE ownership_type='platform' AND title='Internet and Communication';

UPDATE courses SET description='Keep your phone, mobile money and online accounts safe. You will learn to make strong passwords and PINs, turn on two-step verification, and spot fake SMS messages, phishing links and mobile money scams before they cost you.',
  learning_objectives='["Create strong passwords and PINs and keep them private", "Turn on two-step verification for important accounts", "Recognise phishing links, fake SMS and mobile money scams", "Decide what personal information is safe to share"]',
  estimated_duration='About 5 weeks, one lesson a week', target_audience='Adults and young people new to digital tools', updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE ownership_type='platform' AND title='Digital Safety';

UPDATE courses SET description='Put your skills to work on real tasks. You will learn to break a job into clear steps and pick the right tool for it, then build a household budget in a spreadsheet and apply for a job by email with your CV attached.',
  learning_objectives='["Break a task into clear, ordered steps", "Choose the right app or tool for a job", "Build a simple household budget in a spreadsheet", "Apply for a job by email with your CV attached"]',
  estimated_duration='About 4 weeks, one lesson a week', target_audience='Adults and young people new to digital tools', updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE ownership_type='platform' AND title='Digital Problem Solving';
