var express = require('express');
var router = express.Router();
var db = require('../../../server/src/utils/db');
var auth = require('../../../server/src/middleware/auth');
var exp = require('../../../server/src/utils/exp');
var time = require('../../../server/src/utils/time');
var relaySync = require('../../../server/src/utils/relay-sync');
var constants = require('../../../server/src/utils/constants');

router.use(auth.requireAuth);

// ===== 应用启停闸门（社区内容接口）=====
// 社区被管理员停用（app_control.community.enabled=0）后，帖子/评论/榜单/收藏/分组
// 等社区内容接口必须整体下线：否则从「设置 → 我的主页 → 帖子链接」这条深链
// （/community?post=id）仍能绕过前端路由管控读到社区内容，应用停启形同虚设。
//
// 但 /api/community 同时被多个常开应用复用，以下接口属于「公共基础设施」，
// 社区停用必须照常放行，否则会把主页/设置/聊天/搜索一起打瘫：
//   /profile          设置页 + ProfileEditor 的个人资料读写
//   /users/:id/overview  个人主页首屏（资料/统计/等级/封面/关注，不含帖子正文）
//   /likes            个人主页「赞这个人」（target_type=user）
//   /reactions        聊天消息表情回应
//   /search           宿主全局搜索
//   /config           表单下拉数据源（无内容，放行无害）
// 注意白名单按「请求期」读库，停启即时生效、无需重启进程。
var COMMUNITY_INFRA_PATHS = [
  /^\/config$/,
  /^\/profile$/,
  /^\/users\/[^/]+\/overview$/,
  /^\/reactions(?:\/[^/]+)?$/,
  /^\/search$/
];
function isCommunityInfraRequest(req) {
  var p = req.path || '';
  for (var i = 0; i < COMMUNITY_INFRA_PATHS.length; i++) {
    if (COMMUNITY_INFRA_PATHS[i].test(p)) return true;
  }
  // /likes 是共享端点：个人主页只赞用户（target_type=user），必须放行；
  // 社区帖子赞（target_type=post）属于社区内容，社区停用后一并封掉。
  if (p === '/likes') {
    var body = req.body || {};
    return String(body.target_type || '') === 'user';
  }
  return false;
}
router.use(function communityEnabledGate(req, res, next) {
  if (isCommunityInfraRequest(req)) return next();
  try {
    var row = db.prepare('SELECT enabled FROM app_control WHERE app_name = ?').get('community');
    if (row && !row.enabled) {
      return res.status(404).json({ code: 404, message: '社区已停用' });
    }
  } catch (e) {
    // 查询失败按启用处理，与 route-aggregator._isModuleEnabled 的降级口径一致（可用性优先）
  }
  next();
});

// 社区可配置项。
// 食堂列表由部署方在 setup 初始化页配置（写入 .env 的 CANTEEN_LIST，逗号分隔），
// 避免在代码里写死特定学校/单位的名称——这是开源项目，不同部署环境的食堂叫法各不相同。
// 未配置时回落为通用默认名。
var DEFAULT_CANTEENS = ['第一食堂', '第二食堂'];

function getCanteenList() {
  var list = String(process.env.CANTEEN_LIST || '')
    .split(',')
    .map(function(s) { return s.trim(); })
    .filter(function(s) { return s; });
  return list.length ? list : DEFAULT_CANTEENS.slice();
}

// 可配置项（社区前端表单下拉数据源）
// 注意：只作为下拉数据源下发，不用于发布时的强校验——
// pm2 多进程/多实例下 .env 热更新存在时间差，强校验会随机拒绝合法发帖；
// 食堂仅作为展示文本存入 extra_json，宽松处理无害。
router.get('/config', function(req, res) {
  res.json({ code: 200, message: 'ok', data: { canteens: getCanteenList() } });
});

var VALID_POST_TYPES = ['forum', 'food', 'hot', 'poll', 'survey'];
var VALID_TARGET_TYPES = ['post', 'comment', 'user'];
var VALID_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '😡'];

function stripAdminFields(posts, reqUser) {
  var canViewAnonymous = false;
  if (reqUser && reqUser.is_admin === 1) {
    canViewAnonymous = true;
  } else if (reqUser && reqUser.role === 'officer') {
    try {
      var perms = JSON.parse(reqUser.officer_permissions || '[]');
      if (perms.indexOf('manage_community') !== -1) canViewAnonymous = true;
    } catch (e) {}
  }
  if (!canViewAnonymous) {
    for (var i = 0; i < posts.length; i++) {
      delete posts[i].admin_net_name;
      delete posts[i].admin_real_name;
    }
  }
  return posts;
}

function convertTimes(obj) {
  if (!obj) return obj;
  if (obj.created_at) obj.created_at = time.toISOString(obj.created_at);
  if (obj.updated_at) obj.updated_at = time.toISOString(obj.updated_at);
  if (obj.bookmarked_at) obj.bookmarked_at = time.toISOString(obj.bookmarked_at);
  return obj;
}

function convertTimesArray(arr) {
  for (var i = 0; i < arr.length; i++) {
    convertTimes(arr[i]);
  }
  return arr;
}

function isValidType(type, validTypes) {
  return validTypes.indexOf(type) !== -1;
}

function checkRateLimit(userId, action, maxCount, windowSeconds) {
  var now = new Date();
  var windowStart = new Date(now.getTime() - windowSeconds * 1000);
  var windowStr = windowStart.toISOString().replace('T', ' ').substring(0, 19);
  var allowedTables = { community_posts: 'community_posts', community_comments: 'community_comments' };
  var tableName = allowedTables[action.table];
  if (!tableName) return false;
  var countStmt = db.prepare('SELECT COUNT(*) as cnt FROM ' + tableName + ' WHERE user_id = ? AND created_at >= ?');
  var result = countStmt.get(userId, windowStr);
  return result.cnt < maxCount;
}

// ==================== 帖子 CRUD ====================

router.post('/posts', function(req, res) {
  var userId = req.user.user_id;
  var type = req.body.type || 'forum';
  var title = (req.body.title || '').trim();
  var content = (req.body.content || '').trim();
  var isAnonymous = req.body.is_anonymous ? 1 : 0;
  var visibleGroups = req.body.visible_groups || [];
  var hiddenGroups = req.body.hidden_groups || [];

  if (!Array.isArray(visibleGroups)) { visibleGroups = []; }
  if (!Array.isArray(hiddenGroups)) { hiddenGroups = []; }
  var visibleGroupsJson = JSON.stringify(visibleGroups);
  var hiddenGroupsJson = JSON.stringify(hiddenGroups);
  var extraJson;
  var tags = req.body.tags || [];
  if (!Array.isArray(tags)) { tags = []; }
  tags = tags.filter(function(t) { return typeof t === 'string' && t.trim().length > 0 && t.trim().length <= 20; }).slice(0, 5);
  var tagsJson = JSON.stringify(tags);

  if (!content && type !== 'poll' && type !== 'survey') {
    return res.status(400).json({ code: 400, message: '内容不能为空' });
  }
  if (!isValidType(type, VALID_POST_TYPES)) {
    return res.status(400).json({ code: 400, message: '无效的帖子类型' });
  }
  if (type === 'food' && !title.trim()) {
    return res.status(400).json({ code: 400, message: '菜名不能为空' });
  }
  if (type === 'hot' && !title.trim()) {
    return res.status(400).json({ code: 400, message: '标题不能为空' });
  }
  if ((type === 'poll' || type === 'survey') && !title.trim()) {
    return res.status(400).json({ code: 400, message: '标题不能为空' });
  }

  var extraData = req.body.extra || {};
  if (type === 'poll') {
    var pollOptions = extraData.poll_options;
    if (!Array.isArray(pollOptions) || pollOptions.length < 2) {
      return res.status(400).json({ code: 400, message: '投票至少需要2个选项' });
    }
    if (pollOptions.length > 10) {
      return res.status(400).json({ code: 400, message: '投票最多10个选项' });
    }
    extraData.poll_options = pollOptions.filter(function(o) { return typeof o === 'string' && o.trim().length > 0; }).slice(0, 10);
    if (extraData.poll_options.length < 2) {
      return res.status(400).json({ code: 400, message: '投票至少需要2个有效选项' });
    }
    extraData.max_choices = Math.min(Math.max(parseInt(extraData.max_choices) || 1, 1), extraData.poll_options.length);
    extraData.allow_multiple = !!extraData.allow_multiple;
    if (!content) content = title;
  }
  if (type === 'survey') {
    var questions = extraData.questions;
    if (!Array.isArray(questions) || questions.length < 1) {
      return res.status(400).json({ code: 400, message: '问卷至少需要1个问题' });
    }
    if (questions.length > 20) {
      return res.status(400).json({ code: 400, message: '问卷最多20个问题' });
    }
    extraData.questions = questions.slice(0, 20);
    if (!content) content = title;
  }
  extraJson = JSON.stringify(extraData);

  if (!checkRateLimit(userId, { table: 'community_posts' }, 20, 3600)) {
    return res.status(429).json({ code: 429, message: '发帖过于频繁，请稍后再试' });
  }

  var stmt = db.prepare(
    "INSERT INTO community_posts (user_id, type, title, content, anonymous, visible_groups, hidden_groups, extra_json, tags) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
  );
  var result = stmt.run(userId, type, title, content, isAnonymous, visibleGroupsJson, hiddenGroupsJson, extraJson, tagsJson);

  relaySync.updateWatermark('community_posts', result.lastInsertRowid);

  var postStmt = db.prepare(
    'SELECT p.*, u.net_name, u.real_name FROM community_posts p LEFT JOIN users u ON p.user_id = u.user_id WHERE p.id = ?'
  );
  var post = postStmt.get(result.lastInsertRowid);
  post.is_anonymous = post.anonymous;
  // 保存原始 SQLite 时间戳（convertTimes 会转为 ISO 格式用于 API 响应）
  var originalCreatedAt = post.created_at;
  convertTimes(post);

  try { exp.addExp(userId, 'create_post'); } catch (e) { console.error('[Community] Operation failed:', e.message); }

  constants.relayEvent('community_event', {
    action: 'create_post',
    post: {
      id: post.id,
      user_id: post.user_id,
      net_name: post.net_name,
      real_name: post.real_name,
      type: post.type,
      title: post.title,
      content: post.content,
      anonymous: post.anonymous,
      visible_groups: post.visible_groups || '[]',
      hidden_groups: post.hidden_groups || '[]',
      extra_json: post.extra_json || '{}',
      tags: post.tags || '[]',
      created_at: originalCreatedAt
    }
  });

  res.json({ code: 200, message: 'ok', data: post });
});

router.post('/posts/:postId/vote', function(req, res) {
  var userId = req.user.user_id;
  var postId = parseInt(req.params.postId);
  var optionIndex = req.body.option_index;
  var optionIndices = req.body.option_indices;

  if (!postId) {
    return res.status(400).json({ code: 400, message: '无效的帖子ID' });
  }

  try {
    var post = db.prepare('SELECT id, type, extra_json FROM community_posts WHERE id = ?').get(postId);
    if (!post) {
      return res.status(404).json({ code: 404, message: '帖子不存在' });
    }
    if (post.type !== 'poll' && post.type !== 'survey') {
      return res.status(400).json({ code: 400, message: '该帖子不支持投票' });
    }

    var extra = {};
    try { extra = JSON.parse(post.extra_json || '{}'); } catch (e) {}

    var votes = extra.votes || {};
    if (votes[userId]) {
      return res.status(400).json({ code: 400, message: '你已经投过票了' });
    }

    if (post.type === 'poll') {
      var selectedIndices = [];
      if (extra.allow_multiple && Array.isArray(optionIndices)) {
        selectedIndices = optionIndices.filter(function(i) {
          return typeof i === 'number' && i >= 0 && i < (extra.poll_options || []).length;
        }).slice(0, extra.max_choices || 1);
      } else if (typeof optionIndex === 'number' && optionIndex >= 0 && optionIndex < (extra.poll_options || []).length) {
        selectedIndices = [optionIndex];
      }

      if (selectedIndices.length === 0) {
        return res.status(400).json({ code: 400, message: '请选择投票选项' });
      }

      votes[userId] = selectedIndices;
      extra.votes = votes;

      var totalVotes = Object.keys(votes).length;
      var optionCounts = {};
      for (var i = 0; i < (extra.poll_options || []).length; i++) {
        optionCounts[i] = 0;
      }
      for (var uid in votes) {
        var userChoices = votes[uid];
        for (var j = 0; j < userChoices.length; j++) {
          if (optionCounts[userChoices[j]] !== undefined) {
            optionCounts[userChoices[j]]++;
          }
        }
      }
      extra.total_votes = totalVotes;
      extra.option_counts = optionCounts;

      db.prepare('UPDATE community_posts SET extra_json = ? WHERE id = ?')
        .run(JSON.stringify(extra), postId);

      res.json({ code: 200, message: '投票成功', data: { votes: extra.votes, total_votes: extra.total_votes, option_counts: extra.option_counts, user_vote: selectedIndices } });
    } else {
      var answers = req.body.answers;
      if (!Array.isArray(answers) || answers.length === 0) {
        return res.status(400).json({ code: 400, message: '请回答问卷' });
      }

      votes[userId] = answers;
      extra.votes = votes;
      extra.total_votes = Object.keys(votes).length;

      db.prepare('UPDATE community_posts SET extra_json = ? WHERE id = ?')
        .run(JSON.stringify(extra), postId);

      res.json({ code: 200, message: '提交成功', data: { total_votes: extra.total_votes } });
    }
  } catch (e) {
    console.error('[Community] Vote error:', e.message);
    res.status(500).json({ code: 500, message: '投票失败' });
  }
});

router.get('/posts/:postId/results', function(req, res) {
  var userId = req.user.user_id;
  var postId = parseInt(req.params.postId);

  if (!postId) {
    return res.status(400).json({ code: 400, message: '无效的帖子ID' });
  }

  try {
    var post = db.prepare('SELECT id, type, extra_json FROM community_posts WHERE id = ?').get(postId);
    if (!post) {
      return res.status(404).json({ code: 404, message: '帖子不存在' });
    }
    if (post.type !== 'poll' && post.type !== 'survey') {
      return res.status(400).json({ code: 400, message: '该帖子不支持查看结果' });
    }

    var extra = {};
    try { extra = JSON.parse(post.extra_json || '{}'); } catch (e) {}

    var hasVoted = !!(extra.votes && extra.votes[userId]);

    var postRow = db.prepare('SELECT user_id FROM community_posts WHERE id = ?').get(postId);
    var isOwner = postRow && String(postRow.user_id) === String(userId);
    if (!hasVoted && !isOwner) {
      return res.status(403).json({ code: 403, message: '请先投票后再查看结果' });
    }

    if (post.type === 'poll') {
      var pollOptions = extra.poll_options || [];
      var optionCounts = extra.option_counts || {};
      var totalVotes = extra.total_votes || 0;
      var results = [];
      for (var i = 0; i < pollOptions.length; i++) {
        var count = optionCounts[i] || 0;
        results.push({
          index: i,
          text: pollOptions[i],
          count: count,
          percent: totalVotes > 0 ? Math.round(count / totalVotes * 100) : 0
        });
      }
      res.json({
        code: 200,
        data: {
          type: 'poll',
          has_voted: hasVoted,
          user_vote: hasVoted ? extra.votes[userId] : null,
          total_votes: totalVotes,
          allow_multiple: !!extra.allow_multiple,
          max_choices: extra.max_choices || 1,
          results: results
        }
      });
    } else {
      var questions = extra.questions || [];
      var votes = extra.votes || {};
      var totalSurveyVotes = extra.total_votes || 0;
      var questionResults = [];
      for (var qi = 0; qi < questions.length; qi++) {
        var q = questions[qi];
        var qResult = { question: q.question, type: q.type, options: q.options || [], answer_count: 0, option_counts: {}, text_answers_count: 0, text_answers: [] };
        for (var uid in votes) {
          var userAnswers = votes[uid];
          if (userAnswers && userAnswers[qi] !== undefined && userAnswers[qi] !== null && userAnswers[qi] !== '') {
            qResult.answer_count++;
            if (q.type === 'text') {
              qResult.text_answers_count++;
              var answerText = String(userAnswers[qi]);
              if (answerText.trim()) {
                var voterName = null;
                try { var voterRow = db.prepare('SELECT net_name FROM users WHERE user_id = ?').get(uid); if (voterRow) voterName = voterRow.net_name; } catch(e) {}
                qResult.text_answers.push({ user: voterName || '匿名', text: answerText });
              }
            } else {
              var userChoice = userAnswers[qi];
              if (Array.isArray(userChoice)) {
                for (var ci = 0; ci < userChoice.length; ci++) {
                  var optIdx = userChoice[ci];
                  qResult.option_counts[optIdx] = (qResult.option_counts[optIdx] || 0) + 1;
                }
              } else if (typeof userChoice === 'number') {
                qResult.option_counts[userChoice] = (qResult.option_counts[userChoice] || 0) + 1;
              }
            }
          }
        }
        questionResults.push(qResult);
      }
      res.json({
        code: 200,
        data: {
          type: 'survey',
          has_voted: hasVoted,
          total_votes: totalSurveyVotes,
          questions: questionResults
        }
      });
    }
  } catch (e) {
    console.error('[Community] Results error:', e.message);
    res.status(500).json({ code: 500, message: '获取结果失败' });
  }
});

router.get('/posts', function(req, res) {
  var userId = req.user.user_id;
  var isAdmin = req.user.is_admin;
  var canManageCommunity = false;
  if (!isAdmin && req.user.role === 'officer') {
    try {
      var perms = JSON.parse(req.user.officer_permissions || '[]');
      if (perms.indexOf('manage_community') !== -1) canManageCommunity = true;
    } catch (e) {}
  }
  var type = req.query.type || 'forum';
  var featured = req.query.featured;
  var page = Math.max(1, parseInt(req.query.page) || 1);
  var limit = Math.min(50, Math.max(1, parseInt(req.query.limit) || 20));
  var offset = (page - 1) * limit;

  // type=all：个人主页要「TA 发过的全部帖子」，不分论坛/美食/热榜/投票
  if (!isValidType(type, VALID_POST_TYPES) && type !== 'all') {
    type = 'forum';
  }

  var userStmt = db.prepare('SELECT gender FROM users WHERE user_id = ?');
  var user = userStmt.get(userId);
  var userGender = user ? user.gender : '';

  var types = [type];
  if (type === 'all') {
    types = VALID_POST_TYPES.slice();
  } else if (type === 'forum') {
    types = ['forum', 'poll', 'survey'];
  }
  var placeholders = types.map(function() { return '?'; }).join(',');

  var featuredClause = '';
  var featuredParams = [];
  if (featured === '1' || featured === 'true') {
    featuredClause = ' AND featured = 1';
  }

  // 按作者过滤（个人主页「他的帖子」用）。匿名帖在别人眼里不算这个作者发的 ——
  // 否则点进主页就能把匿名帖和作者对应上，匿名就白设了。自己看自己时保留，
  // 与 /my/posts 的行为一致。
  var authorClause = '';
  var authorParams = [];
  var authorId = String(req.query.author_id || '').trim();
  if (authorId) {
    authorClause = ' AND p.user_id = ?';
    authorParams.push(authorId);
    if (authorId !== String(userId)) authorClause += ' AND p.anonymous = 0';
  }

  // 注意表别名 p：authorClause 里用了 p.user_id / p.anonymous，
  // 不给 count 查询起别名会直接 500（no such column: p.user_id）
  var countStmt = db.prepare('SELECT COUNT(*) as total FROM community_posts p WHERE p.type IN (' + placeholders + ')' + featuredClause + authorClause);
  var countParams = types.concat(featuredParams, authorParams);
  var totalResult = countStmt.get.apply(countStmt, countParams);
  var total = totalResult.total;

  var sort = req.query.sort || 'latest';
  var orderStr = 'ORDER BY p.created_at DESC';
  if (sort === 'hot') {
    orderStr = 'ORDER BY p.like_count DESC, p.created_at DESC';
  }

  var listStmt = db.prepare(
    'SELECT p.*, ' +
    'CASE WHEN p.anonymous = 1 THEN NULL ELSE u.net_name END as net_name, ' +
    'CASE WHEN p.anonymous = 1 THEN NULL ELSE u.real_name END as real_name, ' +
    'CASE WHEN p.anonymous = 1 THEN NULL ELSE u.gender END as poster_gender, ' +
    'u.net_name as admin_net_name, ' +
    'u.real_name as admin_real_name ' +
    'FROM community_posts p LEFT JOIN users u ON p.user_id = u.user_id ' +
    'WHERE p.type IN (' + placeholders + ')' + featuredClause + authorClause + ' ' +
    orderStr + ' LIMIT ? OFFSET ?'
  );
  var queryParams = countParams.concat([limit, offset]);
  var posts = listStmt.all.apply(listStmt, queryParams);

  var likeStmt = db.prepare('SELECT target_id FROM community_likes WHERE user_id = ? AND target_type = \'post\'');
  var userLikes = likeStmt.all(userId);
  var likedSet = {};
  for (var i = 0; i < userLikes.length; i++) {
    likedSet[userLikes[i].target_id] = true;
  }

  var bookmarkStmt = db.prepare('SELECT post_id FROM community_bookmarks WHERE user_id = ?');
  var userBookmarks = bookmarkStmt.all(userId);
  var bookmarkSet = {};
  for (var b = 0; b < userBookmarks.length; b++) {
    bookmarkSet[userBookmarks[b].post_id] = true;
  }

  var filteredPosts = [];

  // Collect all unique group IDs for batch query
  var allGroupIds = {};
  for (var k = 0; k < posts.length; k++) {
    var vIds = [];
    var hIds = [];
    try { vIds = JSON.parse(posts[k].visible_groups || '[]'); } catch (e) { console.error('[Community] Operation failed:', e.message); }
    try { hIds = JSON.parse(posts[k].hidden_groups || '[]'); } catch (e) { console.error('[Community] Operation failed:', e.message); }
    for (var vi = 0; vi < vIds.length; vi++) { allGroupIds[vIds[vi]] = true; }
    for (var hi = 0; hi < hIds.length; hi++) { allGroupIds[hIds[hi]] = true; }
  }

  // Single batch query for all group names
  var groupNameMap = {};
  var uniqueGroupIds = Object.keys(allGroupIds);
  if (uniqueGroupIds.length > 0) {
    var batchPlaceholders = uniqueGroupIds.map(function() { return '?'; }).join(',');
    var batchStmt = db.prepare('SELECT id, name FROM community_groups WHERE id IN (' + batchPlaceholders + ')');
    var batchRows = batchStmt.all.apply(batchStmt, uniqueGroupIds);
    for (var bi = 0; bi < batchRows.length; bi++) {
      groupNameMap[batchRows[bi].id] = batchRows[bi].name;
    }
  }

  for (var j = 0; j < posts.length; j++) {
    var post = posts[j];
    post.liked = !!likedSet[post.id];
    post.is_anonymous = post.anonymous;
    post.bookmarked = !!bookmarkSet[post.id];
    try { post.tags = JSON.parse(post.tags || '[]'); } catch (e) { post.tags = []; }
    // 从 extra_json 解析 relayed_from 到顶层
    try {
      var postExtra = JSON.parse(post.extra_json || '{}');
      if (postExtra.relayed_from) {
        post.relayed_from = postExtra.relayed_from;
      }
    } catch (e) {}

    if (isAdmin || canManageCommunity) {
      filteredPosts.push(post);
      continue;
    }

    if (post.user_id === userId) {
      filteredPosts.push(post);
      continue;
    }

    var visible = [];
    var hidden = [];
    try { visible = JSON.parse(post.visible_groups || '[]'); } catch (e) { console.error('[Community] Operation failed:', e.message); }
    try { hidden = JSON.parse(post.hidden_groups || '[]'); } catch (e) { console.error('[Community] Operation failed:', e.message); }

    if (visible.length > 0) {
      var groupNames = visible.map(function(gid) { return groupNameMap[gid]; }).filter(function(n) { return n; });
      if (groupNames.indexOf(userGender) === -1 && groupNames.indexOf('全部') === -1) {
        continue;
      }
    }

    if (hidden.length > 0) {
      var hiddenNames = hidden.map(function(gid) { return groupNameMap[gid]; }).filter(function(n) { return n; });
      if (hiddenNames.indexOf(userGender) !== -1) {
        continue;
      }
    }

    filteredPosts.push(post);
  }

  convertTimesArray(filteredPosts);
  stripAdminFields(filteredPosts, req.user);

  // total 必须用 SQL count 的未过滤总数：filteredPosts 是当页可见性过滤后的条数，
  // 拿它当 total 会让前端总页数随翻页漂移（每页过滤掉的数量不同）
  res.json({ code: 200, message: 'ok', data: { posts: filteredPosts, total: totalResult.total, page: page } });
});

router.get('/posts/:id', function(req, res) {
  var userId = req.user.user_id;
  var postId = parseInt(req.params.id);
  if (isNaN(postId)) {
    return res.status(400).json({ code: 400, message: '无效的帖子ID' });
  }

  var stmt = db.prepare(
    'SELECT p.*, ' +
    'CASE WHEN p.anonymous = 1 THEN NULL ELSE u.net_name END as net_name, ' +
    'CASE WHEN p.anonymous = 1 THEN NULL ELSE u.real_name END as real_name, ' +
    'u.net_name as admin_net_name, ' +
    'u.real_name as admin_real_name ' +
    'FROM community_posts p LEFT JOIN users u ON p.user_id = u.user_id ' +
    'WHERE p.id = ?'
  );
  var post = stmt.get(postId);
  if (!post) {
    return res.status(404).json({ code: 404, message: '帖子不存在' });
  }

  var likeCheck = db.prepare('SELECT id FROM community_likes WHERE user_id = ? AND target_type = \'post\' AND target_id = ?');
  post.liked = !!likeCheck.get(userId, String(postId));
  post.is_anonymous = post.anonymous;
  try { post.tags = JSON.parse(post.tags || '[]'); } catch (e) { post.tags = []; }
  // 从 extra_json 解析 relayed_from 到顶层
  try {
    var detailExtra = JSON.parse(post.extra_json || '{}');
    if (detailExtra.relayed_from) {
      post.relayed_from = detailExtra.relayed_from;
    }
  } catch (e) {}

  var bookmarkCheck = db.prepare('SELECT id FROM community_bookmarks WHERE user_id = ? AND post_id = ?');
  post.bookmarked = !!bookmarkCheck.get(userId, postId);

  convertTimes(post);
  stripAdminFields([post], req.user);

  res.json({ code: 200, message: 'ok', data: post });
});

router.delete('/posts/:id', function(req, res) {
  var userId = req.user.user_id;
  var isAdmin = req.user.is_admin;
  var canManageCommunity = false;
  if (!isAdmin) {
    try {
      var dbUser = db.prepare('SELECT is_admin, role, officer_permissions FROM users WHERE user_id = ?').get(userId);
      if (dbUser && dbUser.is_admin === 1) isAdmin = 1;
      if (dbUser && dbUser.role === 'officer') {
        try {
          var perms = JSON.parse(dbUser.officer_permissions || '[]');
          if (perms.indexOf('manage_community') !== -1) canManageCommunity = true;
        } catch (e2) {}
      }
    } catch (e) { console.error('[Community] Operation failed:', e.message); }
  }
  var postId = parseInt(req.params.id);
  if (isNaN(postId)) {
    return res.status(400).json({ code: 400, message: '无效的帖子ID' });
  }

  var checkStmt = db.prepare('SELECT user_id FROM community_posts WHERE id = ?');
  var post = checkStmt.get(postId);
  if (!post) {
    return res.status(404).json({ code: 404, message: '帖子不存在' });
  }
  if (post.user_id !== userId && !isAdmin && !canManageCommunity) {
    return res.status(403).json({ code: 403, message: '无权删除此帖子' });
  }

  var commentIds = db.prepare('SELECT id FROM community_comments WHERE post_id = ?').all(postId).map(function(c) { return c.id; });
  if (commentIds.length > 0) {
    var placeholders = commentIds.map(function() { return '?'; }).join(',');
    db.prepare('DELETE FROM community_likes WHERE target_type = \'comment\' AND target_id IN (' + placeholders + ')').run(commentIds);
  }
  db.prepare('DELETE FROM community_likes WHERE target_type = \'post\' AND target_id = ?').run(String(postId));
  db.prepare('DELETE FROM community_comments WHERE post_id = ?').run(postId);
  db.prepare('DELETE FROM community_posts WHERE id = ?').run(postId);

  relaySync.recordTombstone('community_posts', postId);

  constants.relayEvent('community_event', {
    action: 'delete_post',
    post_id: postId
  });

  res.json({ code: 200, message: 'ok' });
});

// ==================== 评论 ====================

router.post('/posts/:id/comments', function(req, res) {
  var userId = req.user.user_id;
  var postId = parseInt(req.params.id);
  var content = (req.body.content || '').trim();
  var parentId = req.body.parent_id ? parseInt(req.body.parent_id) : null;

  if (isNaN(postId)) {
    return res.status(400).json({ code: 400, message: '无效的帖子ID' });
  }
  if (!content) {
    return res.status(400).json({ code: 400, message: '评论内容不能为空' });
  }

  if (!checkRateLimit(userId, { table: 'community_comments' }, 30, 3600)) {
    return res.status(429).json({ code: 429, message: '评论过于频繁，请稍后再试' });
  }

  var postCheck = db.prepare('SELECT id FROM community_posts WHERE id = ?');
  if (!postCheck.get(postId)) {
    return res.status(404).json({ code: 404, message: '帖子不存在' });
  }

  if (parentId) {
    var parentCheck = db.prepare('SELECT id FROM community_comments WHERE id = ? AND post_id = ?');
    if (!parentCheck.get(parentId, postId)) {
      return res.status(400).json({ code: 400, message: '回复的评论不存在' });
    }
  }

  var stmt = db.prepare('INSERT INTO community_comments (post_id, user_id, parent_id, content) VALUES (?, ?, ?, ?)');
  var result = stmt.run(postId, userId, parentId, content);

  relaySync.updateWatermark('community_comments', result.lastInsertRowid);

  db.prepare('UPDATE community_posts SET comment_count = comment_count + 1, updated_at = datetime(\'now\') WHERE id = ?').run(postId);

  var commentStmt = db.prepare('SELECT c.*, u.net_name, u.real_name FROM community_comments c LEFT JOIN users u ON c.user_id = u.user_id WHERE c.id = ?');
  var comment = commentStmt.get(result.lastInsertRowid);
  comment.like_count = 0;
  convertTimes(comment);

  try { exp.addExp(userId, 'add_comment'); } catch (e) { console.error('[Community] Operation failed:', e.message); }

  constants.relayEvent('community_event', {
    action: 'create_comment',
    comment: {
      id: comment.id,
      post_id: comment.post_id,
      user_id: comment.user_id,
      net_name: comment.net_name,
      real_name: comment.real_name,
      content: comment.content,
      parent_id: comment.parent_id,
      like_count: 0,
      created_at: comment.created_at
    }
  });

  res.json({ code: 200, message: 'ok', data: comment });
});

router.get('/posts/:id/comments', function(req, res) {
  var userId = req.user.user_id;
  var postId = parseInt(req.params.id);
  if (isNaN(postId)) {
    return res.status(400).json({ code: 400, message: '无效的帖子ID' });
  }

  var stmt = db.prepare('SELECT c.*, u.net_name, u.real_name FROM community_comments c LEFT JOIN users u ON c.user_id = u.user_id WHERE c.post_id = ? ORDER BY c.created_at ASC');
  var comments = stmt.all(postId);

  var commentLikeStmt = db.prepare('SELECT target_id FROM community_likes WHERE user_id = ? AND target_type = \'comment\'');
  var commentLikes = commentLikeStmt.all(userId);
  var commentLikedSet = {};
  for (var i = 0; i < commentLikes.length; i++) {
    commentLikedSet[commentLikes[i].target_id] = true;
  }

  for (var j = 0; j < comments.length; j++) {
    comments[j].liked = !!commentLikedSet[comments[j].id];
    if (comments[j].like_count === undefined || comments[j].like_count === null) {
      comments[j].like_count = 0;
    }
  }

  convertTimesArray(comments);

  res.json({ code: 200, message: 'ok', data: comments });
});

// ==================== 点赞 ====================

router.post('/likes', function(req, res) {
  var userId = req.user.user_id;
  var targetType = req.body.target_type;
  var targetId = req.body.target_id;

  if (!targetType || !isValidType(targetType, VALID_TARGET_TYPES)) {
    return res.status(400).json({ code: 400, message: '无效的点赞类型' });
  }

  if (targetType === 'user') {
    targetId = String(targetId);
    if (!targetId) {
      return res.status(400).json({ code: 400, message: '无效的目标ID' });
    }
  } else {
    targetId = parseInt(targetId);
    if (isNaN(targetId) || targetId <= 0) {
      return res.status(400).json({ code: 400, message: '无效的目标ID' });
    }
    targetId = String(targetId);
  }

  var todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  var todayStr = todayStart.toISOString().replace('T', ' ').substring(0, 19);

  var countStmt = db.prepare('SELECT COUNT(*) as cnt FROM community_likes WHERE user_id = ? AND created_at >= ?');
  var todayCount = countStmt.get(userId, todayStr);
  if (todayCount.cnt >= 30) {
    return res.status(429).json({ code: 429, message: '今日点赞次数已达上限（30次）' });
  }

  if (targetType === 'post') {
    var postStmt = db.prepare('SELECT user_id FROM community_posts WHERE id = ?');
    var post = postStmt.get(Number(targetId));
    if (!post) return res.status(404).json({ code: 404, message: '帖子不存在' });
    if (post.user_id === userId) return res.status(400).json({ code: 400, message: '不能给自己的帖子点赞' });
  } else if (targetType === 'comment') {
    var commentStmt = db.prepare('SELECT user_id FROM community_comments WHERE id = ?');
    var comment = commentStmt.get(Number(targetId));
    if (!comment) return res.status(404).json({ code: 404, message: '评论不存在' });
    if (comment.user_id === userId) return res.status(400).json({ code: 400, message: '不能给自己的评论点赞' });
  } else if (targetType === 'user') {
    if (String(targetId) === String(userId)) return res.status(400).json({ code: 400, message: '不能给自己点赞' });
    var userCheck = db.prepare('SELECT id FROM users WHERE user_id = ?');
    if (!userCheck.get(targetId)) return res.status(404).json({ code: 404, message: '用户不存在' });
  }

  var likeResult;
  try {
    likeResult = db.prepare('INSERT INTO community_likes (user_id, target_type, target_id) VALUES (?, ?, ?)').run(userId, targetType, targetId);
    if (likeResult.lastInsertRowid) {
      relaySync.updateWatermark('community_likes', likeResult.lastInsertRowid);
    }
  } catch (e) {
    if (e.message.indexOf('UNIQUE') > -1) {
      return res.status(400).json({ code: 400, message: '已经点过赞了' });
    }
    console.error('[Community] Like insert error:', e.message);
    return res.status(500).json({ code: 500, message: '操作失败' });
  }

  if (targetType === 'post') {
    db.prepare('UPDATE community_posts SET like_count = like_count + 1 WHERE id = ?').run(Number(targetId));
    var postOwner = db.prepare('SELECT user_id FROM community_posts WHERE id = ?').get(Number(targetId));
    if (postOwner && postOwner.user_id !== userId) {
      try { exp.addExp(postOwner.user_id, 'receive_like'); } catch (e) { console.error('[Community] Operation failed:', e.message); }
    }
  } else if (targetType === 'comment') {
    db.prepare('UPDATE community_comments SET like_count = like_count + 1 WHERE id = ?').run(Number(targetId));
    var commentOwner = db.prepare('SELECT user_id FROM community_comments WHERE id = ?').get(Number(targetId));
    if (commentOwner && commentOwner.user_id !== userId) {
      try { exp.addExp(commentOwner.user_id, 'receive_like'); } catch (e) { console.error('[Community] Operation failed:', e.message); }
    }
  }

  constants.relayEvent('community_event', {
    action: 'create_like',
    like: {
      user_id: userId,
      target_type: targetType,
      target_id: targetId
    }
  });

  res.json({ code: 200, message: 'ok' });
});

router.delete('/likes', function(req, res) {
  var userId = req.user.user_id;
  var targetType = req.body.target_type;
  var targetId = req.body.target_id;

  if (!targetType || !isValidType(targetType, VALID_TARGET_TYPES)) {
    return res.status(400).json({ code: 400, message: '无效的点赞类型' });
  }

  if (targetType === 'user') {
    targetId = String(targetId);
  } else {
    targetId = parseInt(targetId);
    if (isNaN(targetId)) {
      return res.status(400).json({ code: 400, message: '无效的目标ID' });
    }
    targetId = String(targetId);
  }

  var result = db.prepare('DELETE FROM community_likes WHERE user_id = ? AND target_type = ? AND target_id = ?').run(userId, targetType, targetId);

  if (result.changes > 0 && targetType === 'post') {
    db.prepare('UPDATE community_posts SET like_count = CASE WHEN like_count > 0 THEN like_count - 1 ELSE 0 END WHERE id = ?').run(Number(targetId));
  }
  if (result.changes > 0 && targetType === 'comment') {
    db.prepare('UPDATE community_comments SET like_count = CASE WHEN like_count > 0 THEN like_count - 1 ELSE 0 END WHERE id = ?').run(Number(targetId));
  }

  if (result.changes > 0) {
    constants.relayEvent('community_event', {
      action: 'delete_like',
      like: {
        user_id: userId,
        target_type: targetType,
        target_id: targetId
      }
    });
  }

  res.json({ code: 200, message: 'ok' });
});

// ==================== 排行榜 ====================

router.get('/ranking/food', function(req, res) {
  var userId = req.user.user_id;
  var limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 50));
  var stmt = db.prepare(
    'SELECT p.*, CASE WHEN p.anonymous = 1 THEN NULL ELSE u.net_name END as net_name, u.net_name as admin_net_name, u.real_name as admin_real_name ' +
    'FROM community_posts p LEFT JOIN users u ON p.user_id = u.user_id ' +
    'WHERE p.type = \'food\' ORDER BY p.like_count DESC, p.created_at DESC LIMIT ?'
  );
  var posts = stmt.all(limit);

  var likeStmt = db.prepare('SELECT target_id FROM community_likes WHERE user_id = ? AND target_type = \'post\'');
  var userLikes = likeStmt.all(userId);
  var likedSet = {};
  for (var i = 0; i < userLikes.length; i++) {
    likedSet[userLikes[i].target_id] = true;
  }
  for (var j = 0; j < posts.length; j++) {
    posts[j].liked = !!likedSet[posts[j].id];
    posts[j].is_anonymous = posts[j].anonymous;
  }

  convertTimesArray(posts);
  stripAdminFields(posts, req.user);

  res.json({ code: 200, message: 'ok', data: posts });
});

router.post('/ranking/food', function(req, res) {
  var userId = req.user.user_id;
  var dishName = (req.body.dish_name || req.body.title || '').trim();
  var canteen = (req.body.canteen || '').trim();
  var windowName = (req.body.window || '').trim();
  var reason = (req.body.reason || req.body.content || '').trim();

  if (!dishName) {
    return res.status(400).json({ code: 400, message: '菜名不能为空' });
  }
  if (dishName.length > 50) {
    return res.status(400).json({ code: 400, message: '菜名不能超过50字' });
  }
  if (!canteen) {
    return res.status(400).json({ code: 400, message: '请选择食堂' });
  }
  if (reason.length > 500) {
    return res.status(400).json({ code: 400, message: '推荐理由不能超过500字' });
  }

  if (!checkRateLimit(userId, { table: 'community_posts' }, 20, 3600)) {
    return res.status(429).json({ code: 429, message: '操作过于频繁，请稍后再试' });
  }

  var extra = JSON.stringify({ canteen: canteen, window: windowName });
  var stmt = db.prepare(
    "INSERT INTO community_posts (user_id, type, title, content, visible_groups, hidden_groups, extra_json) VALUES (?, 'food', ?, ?, '[]', '[]', ?)"
  );
  var result = stmt.run(userId, dishName, reason, extra);

  relaySync.updateWatermark('community_posts', result.lastInsertRowid);

  var postStmt = db.prepare(
    'SELECT p.*, u.net_name, u.real_name FROM community_posts p LEFT JOIN users u ON p.user_id = u.user_id WHERE p.id = ?'
  );
  var post = postStmt.get(result.lastInsertRowid);
  post.is_anonymous = post.anonymous;
  convertTimes(post);

  constants.relayEvent('community_event', {
    action: 'create_post',
    post: {
      id: post.id,
      user_id: post.user_id,
      net_name: post.net_name,
      real_name: post.real_name,
      type: post.type,
      title: post.title,
      content: post.content,
      anonymous: post.anonymous,
      visible_groups: '[]',
      hidden_groups: '[]',
      extra_json: post.extra_json || '{}',
      tags: post.tags || '[]',
      created_at: post.created_at
    }
  });

  res.json({ code: 200, message: 'ok', data: post });
});

router.get('/ranking/hot', function(req, res) {
  var userId = req.user.user_id;
  var limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 50));
  var stmt = db.prepare(
    'SELECT p.*, CASE WHEN p.anonymous = 1 THEN NULL ELSE u.net_name END as net_name, u.net_name as admin_net_name, u.real_name as admin_real_name ' +
    'FROM community_posts p LEFT JOIN users u ON p.user_id = u.user_id ' +
    'WHERE p.type = \'hot\' ORDER BY p.like_count DESC, p.created_at DESC LIMIT ?'
  );
  var posts = stmt.all(limit);

  var likeStmt = db.prepare('SELECT target_id FROM community_likes WHERE user_id = ? AND target_type = \'post\'');
  var userLikes = likeStmt.all(userId);
  var likedSet = {};
  for (var i = 0; i < userLikes.length; i++) {
    likedSet[userLikes[i].target_id] = true;
  }
  for (var j = 0; j < posts.length; j++) {
    posts[j].liked = !!likedSet[posts[j].id];
    posts[j].is_anonymous = posts[j].anonymous;
  }

  convertTimesArray(posts);
  stripAdminFields(posts, req.user);

  res.json({ code: 200, message: 'ok', data: posts });
});

router.post('/ranking/hot', function(req, res) {
  var userId = req.user.user_id;
  var title = (req.body.title || '').trim();
  var detail = (req.body.detail || req.body.content || '').trim();
  var location = (req.body.location || '').trim();

  if (!title) {
    return res.status(400).json({ code: 400, message: '标题不能为空' });
  }
  if (title.length > 100) {
    return res.status(400).json({ code: 400, message: '标题不能超过100字' });
  }
  if (!detail) {
    return res.status(400).json({ code: 400, message: '详情不能为空' });
  }

  if (!checkRateLimit(userId, { table: 'community_posts' }, 20, 3600)) {
    return res.status(429).json({ code: 429, message: '操作过于频繁，请稍后再试' });
  }

  var extra = JSON.stringify({ location: location });
  var stmt = db.prepare(
    "INSERT INTO community_posts (user_id, type, title, content, visible_groups, hidden_groups, extra_json) VALUES (?, 'hot', ?, ?, '[]', '[]', ?)"
  );
  var result = stmt.run(userId, title, detail, extra);

  relaySync.updateWatermark('community_posts', result.lastInsertRowid);

  var postStmt = db.prepare(
    'SELECT p.*, u.net_name, u.real_name FROM community_posts p LEFT JOIN users u ON p.user_id = u.user_id WHERE p.id = ?'
  );
  var post = postStmt.get(result.lastInsertRowid);
  post.is_anonymous = post.anonymous;
  convertTimes(post);

  constants.relayEvent('community_event', {
    action: 'create_post',
    post: {
      id: post.id,
      user_id: post.user_id,
      net_name: post.net_name,
      real_name: post.real_name,
      type: post.type,
      title: post.title,
      content: post.content,
      anonymous: post.anonymous,
      visible_groups: '[]',
      hidden_groups: '[]',
      extra_json: post.extra_json || '{}',
      tags: post.tags || '[]',
      created_at: post.created_at
    }
  });

  res.json({ code: 200, message: 'ok', data: post });
});

// ==================== 个人中心 ====================

router.get('/profile', function(req, res) {
  var userId = req.user.user_id;
  var stmt = db.prepare('SELECT id, user_id, net_name, real_name, gender, wechat, qq, phone, address, signature, privacy_settings, info_json FROM users WHERE user_id = ?');
  var user = stmt.get(userId);
  if (!user) {
    return res.status(404).json({ code: 404, message: '用户不存在' });
  }
  try { user.privacy_settings = JSON.parse(user.privacy_settings || '{}'); } catch (e) { user.privacy_settings = {}; }
  try { var info = JSON.parse(user.info_json || '{}'); user.birthday = info.birthday || ''; user.last_birthday_change = info._last_birthday_change || ''; } catch (e) { user.birthday = ''; user.last_birthday_change = ''; }
  delete user.info_json;
  res.json({ code: 200, message: 'ok', data: user });
});

router.put('/profile', function(req, res) {
  var userId = req.user.user_id;
  var fields = [];
  var values = [];
  var allowedFields = ['wechat', 'qq', 'phone', 'address', 'signature'];

  for (var i = 0; i < allowedFields.length; i++) {
    var field = allowedFields[i];
    if (req.body[field] !== undefined) {
      fields.push(field + ' = ?');
      values.push(String(req.body[field]).substring(0, 200));
    }
  }

  // 处理生日字段（存储在 info_json 中）
  if (req.body.birthday !== undefined) {
    var currentInfo = db.prepare('SELECT info_json FROM users WHERE user_id = ?').get(userId);
    var infoObj = {};
    try { infoObj = JSON.parse(currentInfo.info_json || '{}'); } catch (e) { console.error('[Community] Operation failed:', e.message); }

    // 生日每月只能修改一次
    var oldBirthday = infoObj.birthday || '';
    var newBirthday = String(req.body.birthday).trim();
    if (newBirthday !== oldBirthday) {
      var lastChange = infoObj._last_birthday_change || '';
      if (lastChange) {
        var now = new Date();
        var lastChangeDate = new Date(lastChange);
        var currentMonth = now.getFullYear() + '-' + (now.getMonth() + 1);
        var lastChangeMonth = lastChangeDate.getFullYear() + '-' + (lastChangeDate.getMonth() + 1);
        if (currentMonth === lastChangeMonth) {
          return res.status(400).json({ code: 400, message: '本月已修改过生日，请下个月再试', data: null });
        }
      }
      // 记录本次修改时间
      infoObj._last_birthday_change = new Date().toISOString();
    }

    infoObj.birthday = newBirthday;
    fields.push('info_json = ?');
    values.push(JSON.stringify(infoObj));
  }

  if (req.body.privacy_settings) {
    try {
      var ps = typeof req.body.privacy_settings === 'string' ? JSON.parse(req.body.privacy_settings) : req.body.privacy_settings;
      var sanitizedPs = {};
      var allowedPsKeys = ['wechat', 'qq', 'phone', 'address', 'signature', 'birthday', 'hide_real_name'];
      for (var k = 0; k < allowedPsKeys.length; k++) {
        if (ps[allowedPsKeys[k]] !== undefined) {
          sanitizedPs[allowedPsKeys[k]] = !!ps[allowedPsKeys[k]];
        }
      }
      // ⚠️ 必须是 **merge** 而不是替换：
      //   设置页的「在社区显示真实姓名」开关只会发 { hide_real_name }，
      //   早期的整体替换语义会把它没带的 wechat/qq/phone/address 一起清空
      //   —— 也就是「切一下真名开关，所有联系方式突然变公开」。
      //   现在只覆盖调用方明确传了的键，其余保持原值。
      var existingPs = {};
      try {
        var psRow = db.prepare('SELECT privacy_settings FROM users WHERE user_id = ?').get(userId);
        existingPs = JSON.parse((psRow && psRow.privacy_settings) || '{}') || {};
      } catch (e) { existingPs = {}; }
      var mergedPs = Object.assign({}, existingPs, sanitizedPs);
      fields.push('privacy_settings = ?');
      values.push(JSON.stringify(mergedPs));
    } catch (e) { console.error('[Community] Operation failed:', e.message); }
  }

  if (fields.length === 0) {
    return res.status(400).json({ code: 400, message: '没有需要更新的字段' });
  }

  values.push(userId);
  db.prepare('UPDATE users SET ' + fields.join(', ') + ' WHERE user_id = ?').run(values);

  db.prepare('UPDATE users SET updated_at = datetime(\'now\') WHERE user_id = ?').run(userId);

  try {
    var updatedUser = db.prepare('SELECT net_name, real_name, gender, info_json, wechat, qq, phone, address, signature, privacy_settings FROM users WHERE user_id = ?').get(userId);
    if (updatedUser) {
      constants.relayEvent('user_profile_updated', {
        user_id: userId,
        net_name: updatedUser.net_name,
        real_name: updatedUser.real_name || '',
        gender: updatedUser.gender || '',
        info_json: updatedUser.info_json || '{}',
        wechat: updatedUser.wechat || '',
        qq: updatedUser.qq || '',
        phone: updatedUser.phone || '',
        address: updatedUser.address || '',
        signature: updatedUser.signature || '',
        privacy_settings: updatedUser.privacy_settings || '{}'
      });
    }
  } catch (e) { console.error('[Community] Operation failed:', e.message); }

  res.json({ code: 200, message: 'ok' });
});

// 他人/自己的资料（含隐私过滤），/profile/:userId 与 /users/:userId/overview 共用
// 返回 null 表示用户不存在
function queryUserProfile(targetUserId, currentUserId) {
  var isSelf = String(currentUserId) === String(targetUserId);

  var stmt = db.prepare('SELECT id, user_id, net_name, real_name, gender, wechat, qq, phone, address, signature, privacy_settings, info_json FROM users WHERE user_id = ?');
  var user = stmt.get(targetUserId);
  if (!user) return null;

  // 提取生日；装扮（cosmetic）是公开的社交属性 —— 主页皮肤/红包皮肤就是给人看的，不过隐私过滤
  var birthday = '';
  var cosmetic = null;
  try {
    var info = JSON.parse(user.info_json || '{}');
    birthday = info.birthday || '';
    if (info.cosmetic && typeof info.cosmetic === 'object') cosmetic = info.cosmetic;
  } catch (e) { console.error('[Community] Operation failed:', e.message); }
  delete user.info_json;

  var privacySettings = {};
  try { privacySettings = JSON.parse(user.privacy_settings || '{}'); } catch (e) { console.error('[Community] Operation failed:', e.message); }

  var result = {
    id: user.id,
    net_name: user.net_name,
    gender: user.gender,
    signature: user.signature,
    // 暴露 hide_real_name 标记，供"我的"页条件显示 real_name
    hide_real_name: !!privacySettings.hide_real_name
  };
  if (cosmetic) result.cosmetic = cosmetic;

  // 真实姓名：根据隐私设置决定是否显示（hide_real_name=true 则隐藏，含自己——开关即彻底隐藏）
  if (!privacySettings.hide_real_name) {
    result.real_name = user.real_name;
  }

  // 生日：根据隐私设置决定是否显示（isSelf 也尊重隐私，与真实姓名一致）
  if (isSelf) {
    result.birthday = birthday;
  } else {
    if (!privacySettings.birthday) {
      result.birthday = birthday;
    }
  }

  if (isSelf) {
    result.wechat = user.wechat;
    result.qq = user.qq;
    result.phone = user.phone;
    result.address = user.address;
  } else {
    var privateFields = ['wechat', 'qq', 'phone', 'address'];
    for (var i = 0; i < privateFields.length; i++) {
      var field = privateFields[i];
      if (!privacySettings[field]) {
        result[field] = user[field] || '';
      }
    }
  }

  var likeCountStmt = db.prepare('SELECT COUNT(*) as cnt FROM community_likes WHERE target_type = \'user\' AND target_id = ?');
  result.like_count = likeCountStmt.get(String(targetUserId)).cnt;

  var likedByMe = db.prepare('SELECT id FROM community_likes WHERE user_id = ? AND target_type = \'user\' AND target_id = ?');
  result.liked_by_me = !!likedByMe.get(currentUserId, String(targetUserId));

  return result;
}

router.get('/profile/:userId', function(req, res) {
  var result = queryUserProfile(req.params.userId, req.user.user_id);
  if (!result) {
    return res.status(404).json({ code: 404, message: '用户不存在' });
  }
  res.json({ code: 200, message: 'ok', data: result });
});

// ==================== 分组 ====================

router.get('/groups', function(req, res) {
  var stmt = db.prepare('SELECT * FROM community_groups ORDER BY id ASC');
  var groups = stmt.all();
  res.json({ code: 200, message: 'ok', data: groups });
});

router.post('/groups', function(req, res) {
  var name = (req.body.name || '').trim();
  if (!name) {
    return res.status(400).json({ code: 400, message: '分组名称不能为空' });
  }
  if (name.length > 20) {
    return res.status(400).json({ code: 400, message: '分组名称不能超过20字' });
  }

  try {
    var stmt = db.prepare('INSERT INTO community_groups (name, creator_id) VALUES (?, ?)');
    var result = stmt.run(name, req.user.user_id);
    var group = db.prepare('SELECT * FROM community_groups WHERE id = ?').get(result.lastInsertRowid);
    constants.relayEvent('community_group_created', {
      id: group.id,
      name: group.name,
      creator_id: group.creator_id,
      created_at: group.created_at
    });
    res.json({ code: 200, message: 'ok', data: group });
  } catch (e) {
    if (e.message.indexOf('UNIQUE') > -1) {
      return res.status(400).json({ code: 400, message: '分组名称已存在' });
    }
    console.error('[Community] Group insert error:', e.message);
    return res.status(500).json({ code: 500, message: '创建分组失败' });
  }
});

// ==================== 我的帖子 ====================

// 我的帖子查询（/my/posts 与 /mine/overview 共用一份 SQL，避免两处逻辑漂移）
function queryMyPosts(userId, type, page, limit, reqUser) {
  var offset = (page - 1) * limit;

  var whereStr = 'WHERE p.user_id = ?';
  var params = [userId];

  if (type && isValidType(type, VALID_POST_TYPES)) {
    whereStr += ' AND p.type = ?';
    params.push(type);
  }

  var countStmt = db.prepare('SELECT COUNT(*) as total FROM community_posts p ' + whereStr);
  var total = countStmt.get.apply(countStmt, params).total;

  var listStmt = db.prepare(
    'SELECT p.*, u.net_name FROM community_posts p LEFT JOIN users u ON p.user_id = u.user_id ' +
    whereStr + ' ORDER BY p.created_at DESC LIMIT ? OFFSET ?'
  );
  var queryParams = params.concat([limit, offset]);
  var posts = listStmt.all.apply(listStmt, queryParams);

  for (var i = 0; i < posts.length; i++) {
    posts[i].is_anonymous = posts[i].anonymous;
  }

  convertTimesArray(posts);
  stripAdminFields(posts, reqUser);

  return { posts: posts, total: total, page: page };
}

router.get('/my/posts', function(req, res) {
  var type = req.query.type || '';
  var page = Math.max(1, parseInt(req.query.page) || 1);
  var limit = Math.min(50, Math.max(1, parseInt(req.query.limit) || 20));
  res.json({
    code: 200, message: 'ok',
    data: queryMyPosts(req.user.user_id, type, page, limit, req.user)
  });
});

// ==================== 用户统计 ====================

router.get('/user-stats/:userId', function(req, res) {
  var targetUserId = req.params.userId;
  var postCount = db.prepare('SELECT COUNT(*) as cnt FROM community_posts WHERE user_id = ?').get(targetUserId).cnt;
  var likeReceivedCount = db.prepare(
    "SELECT COUNT(*) as cnt FROM community_likes WHERE target_type = 'user' AND target_id = ?"
  ).get(String(targetUserId)).cnt;
  var postLikeCount = db.prepare(
    "SELECT IFNULL(SUM(like_count), 0) as cnt FROM community_posts WHERE user_id = ?"
  ).get(targetUserId).cnt;
  var totalLikesReceived = likeReceivedCount + postLikeCount;
  var commentCount = db.prepare('SELECT COUNT(*) as cnt FROM community_comments WHERE user_id = ?').get(targetUserId).cnt;
  res.json({
    code: 200, message: 'ok',
    data: {
      post_count: postCount,
      like_count: totalLikesReceived,
      comment_count: commentCount
    }
  });
});

// ==================== 帖子搜索 ====================

router.get('/search', function(req, res) {
  var userId = req.user.user_id;
  var keyword = (req.query.q || '').trim();
  var type = req.query.type || '';
  var page = Math.max(1, parseInt(req.query.page) || 1);
  var limit = Math.min(50, Math.max(1, parseInt(req.query.limit) || 20));
  var offset = (page - 1) * limit;

  if (!keyword) {
    return res.json({ code: 200, message: 'ok', data: { posts: [], total: 0, page: page } });
  }
  if (keyword.length > 50) {
    return res.status(400).json({ code: 400, message: '搜索关键词不能超过50字' });
  }

  var whereStr = "WHERE (p.content LIKE ? OR p.title LIKE ?)";
  var escapedKeyword = keyword.replace(/[%_\\]/g, '\\$&');
  var searchPattern = '%' + escapedKeyword + '%';
  var params = [searchPattern, searchPattern];

  if (type && isValidType(type, VALID_POST_TYPES)) {
    whereStr += ' AND p.type = ?';
    params.push(type);
  }

  var countStmt = db.prepare('SELECT COUNT(*) as total FROM community_posts p ' + whereStr);
  var total = countStmt.get.apply(countStmt, params).total;

  var listStmt = db.prepare(
    'SELECT p.*, ' +
    'CASE WHEN p.anonymous = 1 THEN NULL ELSE u.net_name END as net_name, ' +
    'CASE WHEN p.anonymous = 1 THEN NULL ELSE u.real_name END as real_name, ' +
    'u.net_name as admin_net_name, ' +
    'u.real_name as admin_real_name ' +
    'FROM community_posts p LEFT JOIN users u ON p.user_id = u.user_id ' +
    whereStr + ' ORDER BY p.created_at DESC LIMIT ? OFFSET ?'
  );
  var queryParams = params.concat([limit, offset]);
  var posts = listStmt.all.apply(listStmt, queryParams);

  var likeStmt = db.prepare('SELECT target_id FROM community_likes WHERE user_id = ? AND target_type = \'post\'');
  var userLikes = likeStmt.all(userId);
  var likedSet = {};
  for (var i = 0; i < userLikes.length; i++) {
    likedSet[userLikes[i].target_id] = true;
  }

  var bookmarkStmt = db.prepare('SELECT post_id FROM community_bookmarks WHERE user_id = ?');
  var userBookmarks = bookmarkStmt.all(userId);
  var bookmarkSet = {};
  for (var b = 0; b < userBookmarks.length; b++) {
    bookmarkSet[userBookmarks[b].post_id] = true;
  }

  for (var j = 0; j < posts.length; j++) {
    posts[j].liked = !!likedSet[posts[j].id];
    posts[j].is_anonymous = posts[j].anonymous;
    posts[j].bookmarked = !!bookmarkSet[posts[j].id];
    try { posts[j].tags = JSON.parse(posts[j].tags || '[]'); } catch (e) { posts[j].tags = []; }
  }

  convertTimesArray(posts);
  stripAdminFields(posts, req.user);

  res.json({ code: 200, message: 'ok', data: { posts: posts, total: total, page: page } });
});

// ==================== 收藏 ====================

router.post('/bookmarks/:postId', function(req, res) {
  var userId = req.user.user_id;
  var postId = parseInt(req.params.postId);
  if (isNaN(postId)) {
    return res.status(400).json({ code: 400, message: '无效的帖子ID' });
  }
  var postCheck = db.prepare('SELECT id FROM community_posts WHERE id = ?');
  if (!postCheck.get(postId)) {
    return res.status(404).json({ code: 404, message: '帖子不存在' });
  }
  try {
    var bookmarkResult = db.prepare('INSERT INTO community_bookmarks (user_id, post_id) VALUES (?, ?)').run(userId, postId);
    relaySync.updateWatermark('community_bookmarks', bookmarkResult.lastInsertRowid);
  } catch (e) {
    if (e.message.indexOf('UNIQUE') > -1) {
      return res.status(400).json({ code: 400, message: '已收藏' });
    }
    console.error('[Community] Bookmark insert error:', e.message);
    return res.status(500).json({ code: 500, message: '收藏失败' });
  }

  constants.relayEvent('bookmark_updated', {
    action: 'add',
    user_id: userId,
    post_id: postId,
    created_at: new Date().toISOString()
  });

  res.json({ code: 200, message: 'ok' });
});

router.delete('/bookmarks/:postId', function(req, res) {
  var userId = req.user.user_id;
  var postId = parseInt(req.params.postId);
  if (isNaN(postId)) {
    return res.status(400).json({ code: 400, message: '无效的帖子ID' });
  }
  db.prepare('DELETE FROM community_bookmarks WHERE user_id = ? AND post_id = ?').run(userId, postId);

  constants.relayEvent('bookmark_updated', {
    action: 'remove',
    user_id: userId,
    post_id: postId
  });

  res.json({ code: 200, message: 'ok' });
});

// 收藏列表查询（/bookmarks 与 /mine/overview 共用）
function queryBookmarks(userId, page, limit, reqUser) {
  var offset = (page - 1) * limit;

  var countStmt = db.prepare('SELECT COUNT(*) as total FROM community_bookmarks WHERE user_id = ?');
  var total = countStmt.get(userId).total;

  var stmt = db.prepare(
    'SELECT p.*, ' +
    'CASE WHEN p.anonymous = 1 THEN NULL ELSE u.net_name END as net_name, ' +
    'CASE WHEN p.anonymous = 1 THEN NULL ELSE u.real_name END as real_name, ' +
    'u.net_name as admin_net_name, ' +
    'u.real_name as admin_real_name, ' +
    'b.created_at as bookmarked_at ' +
    'FROM community_bookmarks b ' +
    'JOIN community_posts p ON b.post_id = p.id ' +
    'LEFT JOIN users u ON p.user_id = u.user_id ' +
    'WHERE b.user_id = ? ORDER BY b.created_at DESC LIMIT ? OFFSET ?'
  );
  var posts = stmt.all(userId, limit, offset);

  for (var i = 0; i < posts.length; i++) {
    posts[i].is_anonymous = posts[i].anonymous;
    posts[i].bookmarked = true;
    try { posts[i].tags = JSON.parse(posts[i].tags || '[]'); } catch (e) { posts[i].tags = []; }
  }

  convertTimesArray(posts);
  stripAdminFields(posts, reqUser);

  return { posts: posts, total: total, page: page };
}

router.get('/bookmarks', function(req, res) {
  var page = Math.max(1, parseInt(req.query.page) || 1);
  var limit = Math.min(50, Math.max(1, parseInt(req.query.limit) || 20));
  res.json({
    code: 200, message: 'ok',
    data: queryBookmarks(req.user.user_id, page, limit, req.user)
  });
});

// ==================== 首屏聚合 ====================
// 「我的」页与个人主页原来各要打 5~7 个接口（profile / user-stats / follow / cover /
// level / avatar / posts）。校园平板走 relay 时每个请求都带一次 RTT，串起来就是
// 几百毫秒的空白 + 一堆 0 闪一下。这里把「首屏就要显示的小对象」合并成一次往返
// （约 1~2KB）；帖子列表体积大（带正文），保持独立请求并行拉，避免把首屏拖成几十 KB。
function queryUserOverview(targetUserId, currentUserId, reqUser) {
  // 资料走同一套隐私过滤（自己看自己是完整版，看别人按 privacy_settings 裁剪）
  var profile = queryUserProfile(targetUserId, currentUserId);
  if (!profile) return null;

  // 统计：与 /user-stats 同口径（获赞 = 收到的用户赞 + 帖子累计赞）
  var postCount = db.prepare('SELECT COUNT(*) as cnt FROM community_posts WHERE user_id = ?').get(targetUserId).cnt;
  var likeReceived = db.prepare(
    "SELECT COUNT(*) as cnt FROM community_likes WHERE target_type = 'user' AND target_id = ?"
  ).get(String(targetUserId)).cnt;
  var postLikes = db.prepare('SELECT IFNULL(SUM(like_count), 0) as cnt FROM community_posts WHERE user_id = ?').get(targetUserId).cnt;
  var commentCount = db.prepare('SELECT COUNT(*) as cnt FROM community_comments WHERE user_id = ?').get(targetUserId).cnt;

  // 关注/粉丝
  var followers = db.prepare('SELECT COUNT(*) AS cnt FROM user_follows WHERE followee_id = ?').get(targetUserId).cnt;
  var followingCount = db.prepare('SELECT COUNT(*) AS cnt FROM user_follows WHERE follower_id = ?').get(targetUserId).cnt;

  // 封面：与 /api/user/cover 同一个 payload 形状（前端可以直接复用同一套渲染）
  var coverRow = db.prepare('SELECT cover_hash, cover_crop FROM users WHERE user_id = ?').get(targetUserId) || {};
  var coverHash = coverRow.cover_hash || '';
  var coverCrop = { zoom: 1, ox: 0, oy: 0 };
  try {
    if (coverRow.cover_crop) coverCrop = JSON.parse(coverRow.cover_crop) || coverCrop;
  } catch (e) { /* 损坏的 JSON 用默认裁切 */ }

  // 头像：一起下发，前端直接喂给 UserAvatar（省掉一次 avatar/batch 往返，
  // 头像又是首屏最大的视觉元素，晚到会很显眼）
  var avRow = db.prepare('SELECT avatar_hash, avatar_crop FROM users WHERE user_id = ?').get(targetUserId) || {};
  var avHash = avRow.avatar_hash || '';
  var avCrop = { zoom: 1, ox: 0, oy: 0 };
  try {
    if (avRow.avatar_crop) avCrop = JSON.parse(avRow.avatar_crop) || avCrop;
  } catch (e) { /* 损坏的 JSON 用默认裁切 */ }

  // 等级 + 职务：与 /level/batch-levels 同源，避免两套算法
  var levelMap = exp.getBatchUserLevels([targetUserId]) || {};
  var levelInfo = levelMap[targetUserId] || {};
  var roleRow = db.prepare('SELECT role, officer_title FROM users WHERE user_id = ?').get(targetUserId) || {};
  levelInfo.role = roleRow.role || '';
  levelInfo.officer_title = roleRow.officer_title || '';

  return {
    profile: profile,
    stats: { post_count: postCount, like_count: likeReceived + postLikes, comment_count: commentCount },
    follow: { followers: followers, following_count: followingCount },
    cover: {
      has_cover: !!coverHash,
      hash: coverHash,
      crop: coverCrop,
      url: coverHash ? '/api/cloud/files/' + coverHash + '?w=720' : '',
      full_url: coverHash ? '/api/cloud/files/' + coverHash + '?w=900' : ''
    },
    avatar: { has_avatar: !!avHash, hash: avHash, crop: avCrop },
    level: levelInfo
  };
}

// 「我的」首屏（自己看自己）
router.get('/mine/overview', function(req, res) {
  try {
    var userId = req.user.user_id;
    var data = queryUserOverview(userId, userId, req.user);
    if (!data) return res.status(404).json({ code: 404, message: '用户不存在' });
    res.json({ code: 200, message: 'ok', data: data });
  } catch (e) {
    console.error('[Community] mine overview error:', e.message);
    res.status(500).json({ code: 500, message: '服务器内部错误' });
  }
});

// 任意用户的首屏聚合（个人主页用）。隐私过滤与 /profile/:userId 完全一致：
// 拿别人的 overview 拿不到被设为私密的联系方式，也不会泄漏 privacy_settings 本体。
router.get('/users/:userId/overview', function(req, res) {
  try {
    var data = queryUserOverview(req.params.userId, req.user.user_id, req.user);
    if (!data) return res.status(404).json({ code: 404, message: '用户不存在' });
    res.json({ code: 200, message: 'ok', data: data });
  } catch (e) {
    console.error('[Community] user overview error:', e.message);
    res.status(500).json({ code: 500, message: '服务器内部错误' });
  }
});

// ==================== 分享计数 ====================

router.post('/posts/:id/share', function(req, res) {
  var postId = parseInt(req.params.id);
  if (isNaN(postId)) {
    return res.status(400).json({ code: 400, message: '无效的帖子ID' });
  }
  var postCheck = db.prepare('SELECT id FROM community_posts WHERE id = ?');
  if (!postCheck.get(postId)) {
    return res.status(404).json({ code: 404, message: '帖子不存在' });
  }
  db.prepare('UPDATE community_posts SET share_count = share_count + 1 WHERE id = ?').run(postId);
  constants.relayEvent('community_event', {
    action: 'share_post',
    post_id: postId
  });
  try { exp.addExp(req.user.user_id, 'share_post'); } catch (e) { console.error('[Community] Operation failed:', e.message); }
  res.json({ code: 200, message: 'ok' });
});

// ==================== 消息表情回应 ====================

router.post('/reactions', function(req, res) {
  var userId = req.user.user_id;
  var messageId = parseInt(req.body.message_id);
  var messageType = req.body.message_type || 'public';
  var emoji = req.body.emoji || '';

  if (isNaN(messageId) || !emoji) {
    return res.status(400).json({ code: 400, message: '参数无效' });
  }
  if (VALID_REACTIONS.indexOf(emoji) === -1) {
    return res.status(400).json({ code: 400, message: '不支持的表情' });
  }
  var validMsgTypes = ['public', 'group', 'private'];
  if (validMsgTypes.indexOf(messageType) === -1) {
    return res.status(400).json({ code: 400, message: '无效的消息类型' });
  }

  try {
    var reactionResult = db.prepare('INSERT INTO message_reactions (message_id, message_type, user_id, emoji) VALUES (?, ?, ?, ?)').run(messageId, messageType, userId, emoji);
    relaySync.updateWatermark('message_reactions', reactionResult.lastInsertRowid);
  } catch (e) {
    if (e.message.indexOf('UNIQUE') > -1) {
      return res.status(400).json({ code: 400, message: '已回应过' });
    }
    console.error('[Community] Reaction insert error:', e.message);
    return res.status(500).json({ code: 500, message: '操作失败' });
  }

  constants.relayEvent('message_reaction_added', {
    message_id: messageId,
    message_type: messageType,
    user_id: userId,
    emoji: emoji,
    created_at: new Date().toISOString()
  });

  res.json({ code: 200, message: 'ok' });
});

router.delete('/reactions', function(req, res) {
  var userId = req.user.user_id;
  var messageId = parseInt(req.body.message_id);
  var messageType = req.body.message_type || 'public';
  var emoji = req.body.emoji || '';

  if (isNaN(messageId) || !emoji) {
    return res.status(400).json({ code: 400, message: '参数无效' });
  }

  db.prepare('DELETE FROM message_reactions WHERE message_id = ? AND message_type = ? AND user_id = ? AND emoji = ?').run(messageId, messageType, userId, emoji);

  constants.relayEvent('message_reaction_removed', {
    message_id: messageId,
    message_type: messageType,
    user_id: userId,
    emoji: emoji
  });

  res.json({ code: 200, message: 'ok' });
});

router.get('/reactions/:messageId', function(req, res) {
  var messageId = parseInt(req.params.messageId);
  var messageType = req.query.type || 'public';
  if (isNaN(messageId)) {
    return res.status(400).json({ code: 400, message: '参数无效' });
  }

  var stmt = db.prepare('SELECT emoji, COUNT(*) as count FROM message_reactions WHERE message_id = ? AND message_type = ? GROUP BY emoji');
  var reactions = stmt.all(messageId, messageType);

  var userId = req.user.user_id;
  var myReactions = db.prepare('SELECT emoji FROM message_reactions WHERE message_id = ? AND message_type = ? AND user_id = ?').all(messageId, messageType, userId);
  var myEmojiSet = {};
  for (var i = 0; i < myReactions.length; i++) {
    myEmojiSet[myReactions[i].emoji] = true;
  }

  res.json({ code: 200, message: 'ok', data: { reactions: reactions, my_reactions: myEmojiSet } });
});

// ==================== 精选帖子 ====================

router.patch('/posts/:id/featured', function(req, res) {
  var postId = parseInt(req.params.id);
  var featured = req.body.featured ? 1 : 0;
  if (isNaN(postId)) return res.status(400).json({ code: 400, message: '无效的帖子ID' });
  var canFeature = false;
  if (req.user.is_admin === 1) {
    canFeature = true;
  } else if (req.user.role === 'officer') {
    try {
      var perms = JSON.parse(req.user.officer_permissions || '[]');
      if (perms.indexOf('manage_community') !== -1) canFeature = true;
    } catch (e) {}
  }
  if (!canFeature) return res.status(403).json({ code: 403, message: '无权限精选帖子' });
  var post = db.prepare('SELECT id FROM community_posts WHERE id = ?').get(postId);
  if (!post) return res.status(404).json({ code: 404, message: '帖子不存在' });
  db.prepare('UPDATE community_posts SET featured = ? WHERE id = ?').run(featured, postId);
  res.json({ code: 200, message: featured ? '已精选' : '已取消精选' });
});

// ==================== 删除评论 ====================

router.delete('/comments/:commentId', function(req, res) {
  var commentId = parseInt(req.params.commentId);
  if (isNaN(commentId)) return res.status(400).json({ code: 400, message: '无效的评论ID' });
  var comment = db.prepare('SELECT * FROM community_comments WHERE id = ?').get(commentId);
  if (!comment) return res.status(404).json({ code: 404, message: '评论不存在' });
  var canDelete = false;
  if (String(comment.user_id) === String(req.user.user_id)) {
    canDelete = true;
  } else if (req.user.is_admin === 1) {
    canDelete = true;
  } else if (req.user.role === 'officer') {
    try {
      var perms = JSON.parse(req.user.officer_permissions || '[]');
      if (perms.indexOf('manage_community') !== -1) canDelete = true;
    } catch (e) {}
  }
  if (!canDelete) return res.status(403).json({ code: 403, message: '无权限删除此评论' });
  db.prepare('DELETE FROM community_comments WHERE id = ?').run(commentId);
  db.prepare('DELETE FROM community_comments WHERE parent_id = ?').run(commentId);
  db.prepare('UPDATE community_posts SET comment_count = (SELECT COUNT(*) FROM community_comments WHERE post_id = ?) WHERE id = ?').run(comment.post_id, comment.post_id);
  relaySync.recordTombstone('community_comments', commentId);
  res.json({ code: 200, message: '评论已删除' });
});

module.exports = router;
