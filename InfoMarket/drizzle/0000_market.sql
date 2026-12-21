CREATE TABLE profiles(id TEXT PRIMARY KEY,identity TEXT NOT NULL UNIQUE,username TEXT NOT NULL UNIQUE COLLATE NOCASE,name TEXT NOT NULL,avatar TEXT,bio TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE profile_contacts(user_id TEXT PRIMARY KEY REFERENCES profiles(id),telegram TEXT,visible INTEGER NOT NULL DEFAULT 0);
--> statement-breakpoint
CREATE TABLE user_roles(user_id TEXT PRIMARY KEY REFERENCES profiles(id),role TEXT NOT NULL DEFAULT 'user' CHECK(role IN ('user','admin','owner')),blocked INTEGER NOT NULL DEFAULT 0 CHECK(blocked IN (0,1)));
--> statement-breakpoint
CREATE UNIQUE INDEX one_owner ON user_roles(role) WHERE role='owner';
--> statement-breakpoint
CREATE TABLE categories(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL UNIQUE,icon TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE products(id TEXT PRIMARY KEY,seller_id TEXT NOT NULL REFERENCES profiles(id),category_id INTEGER NOT NULL REFERENCES categories(id),title TEXT NOT NULL,summary TEXT NOT NULL,description TEXT NOT NULL,price REAL NOT NULL CHECK(price>=1 AND price<=1000000),cover TEXT,format TEXT NOT NULL,delivery_method TEXT NOT NULL,terms TEXT NOT NULL DEFAULT '',status TEXT NOT NULL CHECK(status IN ('published','hidden','removed')),created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
--> statement-breakpoint
CREATE INDEX products_seller ON products(seller_id);
--> statement-breakpoint
CREATE TABLE product_images(id TEXT PRIMARY KEY,product_id TEXT NOT NULL REFERENCES products(id),path TEXT NOT NULL UNIQUE);
--> statement-breakpoint
CREATE TABLE seller_payment_details(seller_id TEXT PRIMARY KEY REFERENCES profiles(id),bank TEXT NOT NULL,recipient TEXT NOT NULL,details TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE orders(number INTEGER PRIMARY KEY AUTOINCREMENT,id TEXT NOT NULL UNIQUE,product_id TEXT NOT NULL REFERENCES products(id),buyer_id TEXT NOT NULL REFERENCES profiles(id),seller_id TEXT NOT NULL REFERENCES profiles(id),title TEXT NOT NULL,price REAL NOT NULL CHECK(price>0),status TEXT NOT NULL CHECK(status IN ('awaiting_payment','payment_review','payment_confirmed','payment_rejected','awaiting_delivery','delivered','received','completed','cancelled','disputed')),previous_status TEXT,revision TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,CHECK(buyer_id<>seller_id));
--> statement-breakpoint
CREATE INDEX orders_buyer ON orders(buyer_id);
--> statement-breakpoint
CREATE INDEX orders_seller ON orders(seller_id);
--> statement-breakpoint
CREATE TABLE order_payment_snapshot(order_id TEXT PRIMARY KEY REFERENCES orders(id),bank TEXT NOT NULL,recipient TEXT NOT NULL,details TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE payments(id TEXT PRIMARY KEY,order_id TEXT NOT NULL REFERENCES orders(id),buyer_id TEXT NOT NULL REFERENCES profiles(id),proof_path TEXT NOT NULL UNIQUE,note TEXT NOT NULL DEFAULT '',status TEXT NOT NULL CHECK(status IN ('pending','confirmed','rejected')),created_at TEXT NOT NULL);
--> statement-breakpoint
CREATE UNIQUE INDEX one_pending ON payments(order_id) WHERE status='pending';
--> statement-breakpoint
CREATE TABLE conversations(id TEXT PRIMARY KEY,order_id TEXT UNIQUE REFERENCES orders(id),member_a TEXT NOT NULL REFERENCES profiles(id),member_b TEXT NOT NULL REFERENCES profiles(id),created_at TEXT NOT NULL,CHECK(member_a<>member_b));
--> statement-breakpoint
CREATE UNIQUE INDEX one_chat ON conversations(member_a,member_b) WHERE order_id IS NULL;
--> statement-breakpoint
CREATE TABLE messages(id TEXT PRIMARY KEY,conversation_id TEXT NOT NULL REFERENCES conversations(id),sender_id TEXT NOT NULL REFERENCES profiles(id),body TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL,read_at TEXT);
--> statement-breakpoint
CREATE INDEX messages_chat ON messages(conversation_id,created_at);
--> statement-breakpoint
CREATE TABLE attachments(id TEXT PRIMARY KEY,message_id TEXT NOT NULL REFERENCES messages(id),path TEXT NOT NULL UNIQUE,filename TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE deliveries(id TEXT PRIMARY KEY,order_id TEXT NOT NULL UNIQUE REFERENCES orders(id),seller_id TEXT NOT NULL REFERENCES profiles(id),kind TEXT NOT NULL CHECK(kind IN ('file','link','text','telegram')),content TEXT NOT NULL,filename TEXT,created_at TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE reviews(id TEXT PRIMARY KEY,order_id TEXT NOT NULL UNIQUE REFERENCES orders(id),product_id TEXT NOT NULL REFERENCES products(id),buyer_id TEXT NOT NULL REFERENCES profiles(id),rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),quality INTEGER NOT NULL CHECK(quality BETWEEN 1 AND 5),speed INTEGER NOT NULL CHECK(speed BETWEEN 1 AND 5),body TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE favorites(user_id TEXT NOT NULL REFERENCES profiles(id),product_id TEXT NOT NULL REFERENCES products(id),created_at TEXT NOT NULL,PRIMARY KEY(user_id,product_id));
--> statement-breakpoint
CREATE TABLE notifications(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES profiles(id),title TEXT NOT NULL,body TEXT NOT NULL DEFAULT '',href TEXT,read_at TEXT,created_at TEXT NOT NULL);
--> statement-breakpoint
CREATE INDEX notifications_user ON notifications(user_id,created_at);
--> statement-breakpoint
CREATE TABLE disputes(id TEXT PRIMARY KEY,order_id TEXT NOT NULL REFERENCES orders(id),opened_by TEXT NOT NULL REFERENCES profiles(id),reason TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN ('open','resolved')),resolution TEXT,created_at TEXT NOT NULL);
--> statement-breakpoint
CREATE UNIQUE INDEX one_dispute ON disputes(order_id) WHERE status='open';
--> statement-breakpoint
CREATE TABLE reports(id TEXT PRIMARY KEY,reporter_id TEXT NOT NULL REFERENCES profiles(id),target_type TEXT NOT NULL CHECK(target_type IN ('product','message','user')),target_id TEXT NOT NULL,reason TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN ('open','resolved')),created_at TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE audit_logs(id INTEGER PRIMARY KEY AUTOINCREMENT,actor TEXT,action TEXT NOT NULL,entity TEXT,details TEXT,created_at TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE blocks(blocker TEXT NOT NULL REFERENCES profiles(id),blocked TEXT NOT NULL REFERENCES profiles(id),PRIMARY KEY(blocker,blocked),CHECK(blocker<>blocked));
--> statement-breakpoint
CREATE TABLE files(path TEXT PRIMARY KEY,bucket TEXT NOT NULL CHECK(bucket IN ('public-media','private-files')),owner TEXT NOT NULL REFERENCES profiles(id),mime TEXT NOT NULL,size INTEGER NOT NULL,created_at TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE events(id INTEGER PRIMARY KEY AUTOINCREMENT,created_at TEXT NOT NULL);
