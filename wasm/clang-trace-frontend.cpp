#include "clang/AST/APValue.h"
#include "clang/AST/ASTConsumer.h"
#include "clang/AST/ASTContext.h"
#include "clang/AST/Decl.h"
#include "clang/AST/DeclCXX.h"
#include "clang/AST/Expr.h"
#include "clang/AST/ExprCXX.h"
#include "clang/AST/RecordLayout.h"
#include "clang/AST/Stmt.h"
#include "clang/Basic/Diagnostic.h"
#include "clang/Basic/SourceManager.h"
#include "clang/Frontend/CompilerInstance.h"
#include "clang/Frontend/CompilerInvocation.h"
#include "clang/Frontend/FrontendActions.h"
#include "clang/Frontend/TextDiagnosticPrinter.h"
#include "llvm/ADT/APFloat.h"
#include "llvm/ADT/APSInt.h"
#include "llvm/ADT/SmallString.h"
#include "llvm/Support/JSON.h"
#include "llvm/Support/MemoryBuffer.h"
#include "llvm/Support/VirtualFileSystem.h"
#include "llvm/Support/raw_ostream.h"

#include <chrono>
#include <memory>
#include <string>
#include <vector>

static const char *kVirtualStdHeaderPrefix = R"cpp(
#ifndef COURSE_VIRTUAL_STD_H
#define COURSE_VIRTUAL_STD_H
#define UINT8_MAX 255
#define offsetof(type, member) __builtin_offsetof(type, member)
namespace std {
  using size_t = decltype(sizeof(0));
  using ptrdiff_t = decltype(static_cast<char*>(nullptr) - static_cast<char*>(nullptr));
  using nullptr_t = decltype(nullptr);
  enum class byte : unsigned char {};
  template<class IntegerType>
  constexpr IntegerType to_integer(byte b) noexcept {
    return static_cast<IntegerType>(b);
  }
  using int8_t = signed char;
  using uint8_t = unsigned char;
  using int16_t = short;
  using uint16_t = unsigned short;
  using int32_t = int;
  using uint32_t = unsigned int;
  using int64_t = long;
  using uint64_t = unsigned long;
  using intptr_t = long;
  using uintptr_t = unsigned long;
)cpp";

static const char *kVirtualStdOstreamStandard = R"cpp(
  struct ostream {
    ostream& operator<<(short);
    ostream& operator<<(unsigned short);
    ostream& operator<<(int);
    ostream& operator<<(unsigned int);
    ostream& operator<<(long);
    ostream& operator<<(unsigned long);
    ostream& operator<<(long long);
    ostream& operator<<(unsigned long long);
    ostream& operator<<(float);
    ostream& operator<<(double);
    ostream& operator<<(char);
    ostream& operator<<(const char*);
    ostream& operator<<(const void*);
    ostream& operator<<(ostream& (*)(ostream&));
  };
  extern ostream cout;
  ostream& endl(ostream&);
)cpp";

static const char *kVirtualStdOstreamConstexpr = R"cpp(
  struct ostream {
    constexpr ostream& operator<<(short) { return *this; }
    constexpr ostream& operator<<(unsigned short) { return *this; }
    constexpr ostream& operator<<(int) { return *this; }
    constexpr ostream& operator<<(unsigned int) { return *this; }
    constexpr ostream& operator<<(long) { return *this; }
    constexpr ostream& operator<<(unsigned long) { return *this; }
    constexpr ostream& operator<<(long long) { return *this; }
    constexpr ostream& operator<<(unsigned long long) { return *this; }
    constexpr ostream& operator<<(float) { return *this; }
    constexpr ostream& operator<<(double) { return *this; }
    constexpr ostream& operator<<(char) { return *this; }
    constexpr ostream& operator<<(const char*) { return *this; }
    constexpr ostream& operator<<(const void*) { return *this; }
    constexpr ostream& operator<<(ostream& (*f)(ostream&)) { return f(*this); }
  };
  inline ostream cout{};
  constexpr ostream& endl(ostream& os) { return os; }
)cpp";

static const char *kVirtualStdHeaderSuffix = R"cpp(
}
using size_t = std::size_t;
using ptrdiff_t = std::ptrdiff_t;
using int8_t = std::int8_t;
using uint8_t = std::uint8_t;
using int16_t = std::int16_t;
using uint16_t = std::uint16_t;
using int32_t = std::int32_t;
using uint32_t = std::uint32_t;
using int64_t = std::int64_t;
using uint64_t = std::uint64_t;
using intptr_t = std::intptr_t;
using uintptr_t = std::uintptr_t;
#endif
)cpp";

// The layout and signatures the tracer uses. Like the native header, it takes one line to include,
// and it defines no guard macro a snippet could test.
static const char *kVirtualArrayHeader = R"cpp(
#pragma once
#include <cstddef>
namespace std {
template<class T, size_t N> struct array {
  using value_type = T;
  using size_type = size_t;
  using pointer = T*;
  using const_pointer = const T*;
  using reference = T&;
  using const_reference = const T&;
  T elements[N];
  constexpr reference operator[](size_type i) noexcept { return elements[i]; }
  constexpr const_reference operator[](size_type i) const noexcept { return elements[i]; }
  constexpr pointer data() noexcept { return elements; }
  constexpr const_pointer data() const noexcept { return elements; }
  constexpr size_type size() const noexcept { return N; }
};
template<class T> struct array<T, 0> {};
template<class T, class... U> requires (__is_same(T, U) && ...)
array(T, U...) -> array<T, 1 + sizeof...(U)>;
}
)cpp";

namespace {

using namespace clang;

constexpr uint64_t kMaxArrayElements = 64;

llvm::json::Value formatAPValue(const APValue &V, QualType QT, ASTContext &Ctx) {
  switch (V.getKind()) {
  case APValue::Int: {
    llvm::SmallString<32> S;
    V.getInt().toString(S);
    return llvm::json::Object{
        {"kind", "int"},
        {"value", std::string(S)},
        {"signed", V.getInt().isSigned()},
        {"bits", static_cast<int64_t>(V.getInt().getBitWidth())},
    };
  }
  case APValue::Float: {
    const llvm::APFloat &F = V.getFloat();
    llvm::APInt Bits = F.bitcastToAPInt();
    llvm::SmallString<32> Str;
    F.toString(Str);
    llvm::SmallString<32> Hex;
    Bits.toString(Hex, 16, false);
    return llvm::json::Object{
        {"kind", "float"},
        {"value", std::string(Str)},
        {"bitsHex", std::string(Hex)},
        {"bitWidth", static_cast<int64_t>(Bits.getBitWidth())},
    };
  }
  case APValue::Struct: {
    llvm::json::Object Fields;
    if (const auto *RD = QT->getAsRecordDecl()) {
      unsigned idx = 0;
      for (const FieldDecl *FD : RD->fields()) {
        if (idx < V.getStructNumFields()) {
          Fields[FD->getNameAsString()] = formatAPValue(V.getStructField(idx), FD->getType(), Ctx);
        }
        ++idx;
      }
    }
    return llvm::json::Object{{"kind", "struct"}, {"fields", std::move(Fields)}};
  }
  case APValue::Array: {
    llvm::json::Array Elts;
    QualType ElemQT;
    if (const auto *CAT = Ctx.getAsConstantArrayType(QT)) {
      ElemQT = CAT->getElementType();
    }
    unsigned N = V.getArraySize();
    unsigned Limit = N < kMaxArrayElements ? N : static_cast<unsigned>(kMaxArrayElements);
    unsigned InitN = V.getArrayInitializedElts();
    for (unsigned i = 0; i < Limit; ++i) {
      if (i < InitN) {
        Elts.push_back(formatAPValue(V.getArrayInitializedElt(i), ElemQT, Ctx));
      } else if (V.hasArrayFiller()) {
        Elts.push_back(formatAPValue(V.getArrayFiller(), ElemQT, Ctx));
      } else {
        Elts.push_back(llvm::json::Object{{"kind", "uninit"}});
      }
    }
    llvm::json::Object Out{{"kind", "array"}, {"length", static_cast<int64_t>(N)}, {"elements", std::move(Elts)}};
    if (N > kMaxArrayElements) Out["truncated"] = true;
    return Out;
  }
  case APValue::Indeterminate:
    return llvm::json::Object{{"kind", "indeterminate"}};
  case APValue::None:
    return llvm::json::Object{{"kind", "none"}};
  default:
    return llvm::json::Object{{"kind", "other"}, {"repr", V.getAsString(Ctx, QT)}};
  }
}

llvm::json::Array formatNotes(const llvm::SmallVectorImpl<PartialDiagnosticAt> &Notes,
                              ASTContext &Ctx) {
  llvm::json::Array Out;
  const SourceManager &SM = Ctx.getSourceManager();
  DiagnosticsEngine &Diags = Ctx.getDiagnostics();
  for (const auto &Note : Notes) {
    llvm::SmallString<128> Msg;
    Note.second.EmitToString(Diags, Msg);
    PresumedLoc PL = SM.getPresumedLoc(Note.first);
    llvm::json::Object Entry{{"message", std::string(Msg)}};
    if (PL.isValid()) {
      Entry["file"] = PL.getFilename();
      Entry["line"] = static_cast<int64_t>(PL.getLine());
      Entry["col"] = static_cast<int64_t>(PL.getColumn());
    }
    Out.push_back(std::move(Entry));
  }
  return Out;
}

llvm::json::Object formatRecordLayout(const CXXRecordDecl *RD, ASTContext &Ctx) {
  const ASTRecordLayout &RL = Ctx.getASTRecordLayout(RD);
  llvm::json::Array FieldsJson;
  unsigned idx = 0;
  for (const FieldDecl *FD : RD->fields()) {
    TypeInfoChars TI = Ctx.getTypeInfoInChars(FD->getType());
    uint64_t OffsetBits = RL.getFieldOffset(idx);
    llvm::json::Object FieldJson{
        {"name", FD->getNameAsString()},
        {"type", FD->getType().getAsString()},
        {"canonical", FD->getType().getCanonicalType().getAsString()},
        {"offset", static_cast<int64_t>(OffsetBits / 8)},
        {"size", static_cast<int64_t>(TI.Width.getQuantity())},
        {"align", static_cast<int64_t>(TI.Align.getQuantity())},
    };
    if (FD->isBitField() || (OffsetBits % 8) != 0) {
      FieldJson["bitOffset"] = static_cast<int64_t>(OffsetBits);
    }
    FieldsJson.push_back(std::move(FieldJson));
    ++idx;
  }
  return llvm::json::Object{
      {"name", RD->getNameAsString()},
      {"size", static_cast<int64_t>(RL.getSize().getQuantity())},
      {"align", static_cast<int64_t>(RL.getAlignment().getQuantity())},
      {"fields", std::move(FieldsJson)},
  };
}

void collectLocalDecls(Stmt *S, std::vector<VarDecl *> &Vars) {
  if (!S) return;
  if (auto *DS = dyn_cast<DeclStmt>(S)) {
    for (Decl *D : DS->decls()) {
      if (auto *VD = dyn_cast<VarDecl>(D)) {
        Vars.push_back(VD);
      }
    }
  }
  for (Stmt *Child : S->children()) {
    collectLocalDecls(Child, Vars);
  }
}

bool stmtContainsReturn(const Stmt *S) {
  if (!S) return false;
  if (isa<ReturnStmt>(S)) return true;
  for (const Stmt *Child : S->children()) {
    if (stmtContainsReturn(Child)) return true;
  }
  return false;
}

bool isStdArrayRecord(const CXXRecordDecl *RD) {
  if (!RD || RD->getName() != "array") return false;
  const DeclContext *DC = RD->getDeclContext();
  if (const auto *ND = dyn_cast_or_null<NamespaceDecl>(DC)) {
    return ND->getName() == "std";
  }
  return false;
}

bool typeContainsPointer(QualType T, ASTContext &Ctx) {
  // References are terminal address-bearing members (also prevents cycles like `Node& self`).
  if (T->isReferenceType() || T->isPointerType()) return true;
  if (const auto *CAT = Ctx.getAsConstantArrayType(T)) {
    return typeContainsPointer(CAT->getElementType(), Ctx);
  }
  if (const auto *RD = T->getAsCXXRecordDecl()) {
    for (const FieldDecl *FD : RD->fields()) {
      if (typeContainsPointer(FD->getType(), Ctx)) return true;
    }
  }
  return false;
}

class CourseEvalConsumer : public ASTConsumer {
  bool PerStatement;
  unsigned SynthCounter = 0;

  struct PointerCandidate {
    std::string Label;
    QualType ObjectType;
    Expr *TypedAddr; // T*
    Expr *VoidAddr;  // const void*
    bool OnePastEnd;
  };

  bool evalSynthFunc(ASTContext &Ctx, QualType RetTy, CompoundStmt *Body,
                     const std::vector<VarDecl *> &ReparentVars,
                     Expr::EvalResult &Result,
                     llvm::SmallVectorImpl<PartialDiagnosticAt> &Notes) {
    SourceLocation Loc = Body->getBeginLoc();
    std::string Name = "__course_synth_" + std::to_string(++SynthCounter);
    DeclarationName DN(&Ctx.Idents.get(Name));
    FunctionProtoType::ExtProtoInfo EPI;
    QualType FnTy = Ctx.getFunctionType(RetTy, {}, EPI);
    FunctionDecl *FD = FunctionDecl::Create(
        Ctx, Ctx.getTranslationUnitDecl(), Loc, Loc, DN, FnTy,
        Ctx.getTrivialTypeSourceInfo(FnTy, Loc), SC_None,
        /*UsesFPIntrin=*/false, /*isInlineSpecified=*/true,
        /*hasWrittenPrototype=*/true, ConstexprSpecKind::Constexpr);
    FD->setBody(Body);

    std::vector<DeclContext *> OldDCs;
    OldDCs.reserve(ReparentVars.size());
    for (VarDecl *V : ReparentVars) {
      OldDCs.push_back(V->getDeclContext());
      V->setDeclContext(FD);
    }

    DeclRefExpr *Ref = DeclRefExpr::Create(
        Ctx, NestedNameSpecifierLoc(), Loc, FD, false, Loc, FnTy, VK_LValue);
    QualType FnPtrTy = Ctx.getPointerType(FnTy);
    ImplicitCastExpr *Decay = ImplicitCastExpr::Create(
        Ctx, FnPtrTy, CK_FunctionToPointerDecay, Ref, nullptr, VK_PRValue,
        FPOptionsOverride());
    CallExpr *Call = CallExpr::Create(
        Ctx, Decay, {}, RetTy, VK_PRValue, Loc, FPOptionsOverride());

    Result.Diag = &Notes;
    bool Ok = Call->EvaluateAsConstantExpr(Result, Ctx);

    for (size_t i = 0; i < ReparentVars.size(); ++i) {
      ReparentVars[i]->setDeclContext(OldDCs[i]);
    }
    return Ok;
  }

  Expr *toConstVoidPtr(ASTContext &Ctx, Expr *E) {
    QualType ConstVoidPtr = Ctx.getPointerType(Ctx.VoidTy.withConst());
    return ImplicitCastExpr::Create(Ctx, ConstVoidPtr, CK_BitCast, E, nullptr,
                                    VK_PRValue, FPOptionsOverride());
  }

  Expr *makeAddrOf(ASTContext &Ctx, Expr *LVal, SourceLocation Loc) {
    QualType PtrT = Ctx.getPointerType(LVal->getType());
    return UnaryOperator::Create(Ctx, LVal, UO_AddrOf, PtrT, VK_PRValue,
                                 OK_Ordinary, Loc, false, FPOptionsOverride());
  }

  void collectCandidates(ASTContext &Ctx, const std::string &Name, Expr *BaseLVal,
                         QualType T, SourceLocation Loc,
                         std::vector<PointerCandidate> &Out) {
    // Do not recurse through reference fields (avoids cycles such as `struct Node { Node& self; }`).
    if (T->isReferenceType()) return;
    Expr *Addr = makeAddrOf(Ctx, BaseLVal, Loc);
    Out.push_back({Name, T, Addr, toConstVoidPtr(Ctx, Addr), false});

    if (const auto *CAT = Ctx.getAsConstantArrayType(T)) {
      uint64_t N = CAT->getZExtSize();
      QualType ElemT = CAT->getElementType();
      for (uint64_t i = 0; i < N && i < kMaxArrayElements; ++i) {
        Expr *Idx = IntegerLiteral::Create(
            Ctx, llvm::APInt(64, i), Ctx.UnsignedLongTy, Loc);
        Expr *Decay = ImplicitCastExpr::Create(
            Ctx, Ctx.getPointerType(ElemT), CK_ArrayToPointerDecay, BaseLVal,
            nullptr, VK_PRValue, FPOptionsOverride());
        Expr *Sub = new (Ctx) ArraySubscriptExpr(
            Decay, Idx, ElemT, VK_LValue, OK_Ordinary, Loc);
        collectCandidates(Ctx, Name + ".[" + std::to_string(i) + "]", Sub, ElemT, Loc, Out);
      }
      Expr *EndIdx = IntegerLiteral::Create(
          Ctx, llvm::APInt(64, N), Ctx.UnsignedLongTy, Loc);
      Expr *Decay = ImplicitCastExpr::Create(
          Ctx, Ctx.getPointerType(ElemT), CK_ArrayToPointerDecay, BaseLVal,
          nullptr, VK_PRValue, FPOptionsOverride());
      Expr *OnePast = BinaryOperator::Create(
          Ctx, Decay, EndIdx, BO_Add, Ctx.getPointerType(ElemT), VK_PRValue,
          OK_Ordinary, Loc, FPOptionsOverride());
      Out.push_back({Name + ".[" + std::to_string(N) + "] (one-past-end)",
                     ElemT, OnePast, toConstVoidPtr(Ctx, OnePast), true});
    } else if (const auto *RD = T->getAsCXXRecordDecl()) {
      bool StdArr = isStdArrayRecord(RD);
      for (const FieldDecl *FD : RD->fields()) {
        MemberExpr *ME = MemberExpr::CreateImplicit(
            Ctx, BaseLVal, false, const_cast<FieldDecl *>(FD), FD->getType(),
            VK_LValue, OK_Ordinary);
        if (StdArr && FD->getName() == "elements") {
          // Expose std::array elements directly under `Name.[i]` to match tracer paths.
          if (const auto *CAT = Ctx.getAsConstantArrayType(FD->getType())) {
            uint64_t N = CAT->getZExtSize();
            QualType ElemT = CAT->getElementType();
            for (uint64_t i = 0; i < N && i < kMaxArrayElements; ++i) {
              Expr *Idx = IntegerLiteral::Create(
                  Ctx, llvm::APInt(64, i), Ctx.UnsignedLongTy, Loc);
              Expr *Decay = ImplicitCastExpr::Create(
                  Ctx, Ctx.getPointerType(ElemT), CK_ArrayToPointerDecay, ME,
                  nullptr, VK_PRValue, FPOptionsOverride());
              Expr *Sub = new (Ctx) ArraySubscriptExpr(
                  Decay, Idx, ElemT, VK_LValue, OK_Ordinary, Loc);
              collectCandidates(Ctx, Name + ".[" + std::to_string(i) + "]", Sub, ElemT, Loc, Out);
            }
            Expr *EndIdx = IntegerLiteral::Create(
                Ctx, llvm::APInt(64, N), Ctx.UnsignedLongTy, Loc);
            Expr *Decay = ImplicitCastExpr::Create(
                Ctx, Ctx.getPointerType(ElemT), CK_ArrayToPointerDecay, ME,
                nullptr, VK_PRValue, FPOptionsOverride());
            Expr *OnePast = BinaryOperator::Create(
                Ctx, Decay, EndIdx, BO_Add, Ctx.getPointerType(ElemT), VK_PRValue,
                OK_Ordinary, Loc, FPOptionsOverride());
            Out.push_back({Name + ".[" + std::to_string(N) + "] (one-past-end)",
                           ElemT, OnePast, toConstVoidPtr(Ctx, OnePast), true});
          }
        } else {
          collectCandidates(Ctx, Name + "." + FD->getNameAsString(), ME, FD->getType(), Loc, Out);
        }
      }
    }
  }

  llvm::json::Object evalPointerExpr(ASTContext &Ctx, const std::vector<Stmt *> &Prefix,
                                     Expr *PtrLVal, QualType DeclType, bool IsRef,
                                     const std::vector<VarDecl *> &LiveVars,
                                     SourceLocation Loc) {
    QualType ConstVoidPtr = Ctx.getPointerType(Ctx.VoidTy.withConst());
    std::vector<PointerCandidate> Cands;
    for (VarDecl *V : LiveVars) {
      if (V->getType()->isReferenceType()) continue;
      Expr *DR = DeclRefExpr::Create(Ctx, NestedNameSpecifierLoc(), Loc, V, false,
                                     Loc, V->getType(), VK_LValue);
      collectCandidates(Ctx, V->getNameAsString(), DR, V->getType(), Loc, Cands);
    }

    QualType PointeeT;
    Expr *TypedSubject = nullptr;
    if (IsRef) {
      PointeeT = DeclType.getNonReferenceType();
      TypedSubject = makeAddrOf(Ctx, PtrLVal, Loc);
    } else {
      PointeeT = DeclType->getPointeeType();
      TypedSubject = ImplicitCastExpr::Create(
          Ctx, DeclType.getUnqualifiedType(), CK_LValueToRValue, PtrLVal,
          nullptr, VK_PRValue, FPOptionsOverride());
    }
    Expr *VoidSubject = toConstVoidPtr(Ctx, TypedSubject);

    // Order in-bounds candidate checks: exact pointee-type matches first (distinguishing &s vs &s.x
    // and &arr vs &arr[0] for typed pointers), then remaining void* comparisons.
    // One-past-the-end candidates are probed separately only if no in-bounds object matches,
    // because C++ constexpr forbids comparing a live object's address with another object's
    // one-past-the-end pointer (unspecified value).
    std::vector<size_t> InBounds;
    std::vector<size_t> OnePastCands;
    InBounds.reserve(Cands.size());
    bool IsVoidPtr = PointeeT->isVoidType();
    if (!IsVoidPtr) {
      for (size_t i = 0; i < Cands.size(); ++i) {
        if (Cands[i].OnePastEnd) {
          OnePastCands.push_back(i);
        } else if (Ctx.hasSameUnqualifiedType(PointeeT, Cands[i].ObjectType)) {
          InBounds.push_back(i);
        }
      }
    }
    for (size_t i = 0; i < Cands.size(); ++i) {
      if (Cands[i].OnePastEnd) {
        if (IsVoidPtr) OnePastCands.push_back(i);
      } else if (IsVoidPtr || !Ctx.hasSameUnqualifiedType(PointeeT, Cands[i].ObjectType)) {
        InBounds.push_back(i);
      }
    }

    std::vector<Stmt *> Stmts(Prefix.begin(), Prefix.end());
    {
      Expr *NullPtr = ImplicitCastExpr::Create(
          Ctx, ConstVoidPtr, CK_NullToPointer,
          new (Ctx) CXXNullPtrLiteralExpr(Ctx.NullPtrTy, Loc), nullptr,
          VK_PRValue, FPOptionsOverride());
      Expr *Eq = BinaryOperator::Create(Ctx, VoidSubject, NullPtr, BO_EQ, Ctx.BoolTy,
                                        VK_PRValue, OK_Ordinary, Loc, FPOptionsOverride());
      Expr *Zero = IntegerLiteral::Create(Ctx, llvm::APInt(32, 0, true), Ctx.IntTy, Loc);
      Stmts.push_back(IfStmt::Create(Ctx, Loc, IfStatementKind::Ordinary, nullptr, nullptr,
                                     Eq, Loc, Loc, ReturnStmt::Create(Ctx, Loc, Zero, nullptr)));
    }
    for (size_t idx = 0; idx < InBounds.size(); ++idx) {
      size_t Ci = InBounds[idx];
      Expr *Eq = BinaryOperator::Create(Ctx, VoidSubject, Cands[Ci].VoidAddr, BO_EQ,
                                        Ctx.BoolTy, VK_PRValue, OK_Ordinary, Loc,
                                        FPOptionsOverride());
      Expr *Code = IntegerLiteral::Create(
          Ctx, llvm::APInt(32, static_cast<int64_t>(Ci + 1), true), Ctx.IntTy, Loc);
      Stmts.push_back(IfStmt::Create(Ctx, Loc, IfStatementKind::Ordinary, nullptr, nullptr,
                                     Eq, Loc, Loc, ReturnStmt::Create(Ctx, Loc, Code, nullptr)));
    }
    Expr *Neg1 = IntegerLiteral::Create(Ctx, llvm::APInt(32, -1, true), Ctx.IntTy, Loc);
    Stmts.push_back(ReturnStmt::Create(Ctx, Loc, Neg1, nullptr));

    CompoundStmt *Body = CompoundStmt::Create(Ctx, Stmts, FPOptionsOverride(), Loc, Loc);
    Expr::EvalResult Res;
    llvm::SmallVector<PartialDiagnosticAt, 8> Notes;
    bool InBoundsOk = evalSynthFunc(Ctx, Ctx.IntTy, Body, LiveVars, Res, Notes);
    if (InBoundsOk) {
      int64_t Code = Res.Val.getInt().getSExtValue();
      if (Code == 0) {
        return llvm::json::Object{{"kind", "pointer"}, {"target", nullptr}};
      }
      if (Code > 0 && static_cast<size_t>(Code) <= Cands.size()) {
        const auto &Matched = Cands[Code - 1];
        // For void*, disambiguate same-address objects (e.g. &s vs &s.x) via C++26 typed cast-back.
        if (IsVoidPtr) {
          for (const auto &Cand : Cands) {
            if (Cand.OnePastEnd) continue;
            QualType ConstCandPtr = Ctx.getPointerType(Cand.ObjectType.withConst());
            Expr *CastBack = ImplicitCastExpr::Create(
                Ctx, ConstCandPtr, CK_BitCast, VoidSubject, nullptr, VK_PRValue,
                FPOptionsOverride());
            Expr *CandConst = ImplicitCastExpr::Create(
                Ctx, ConstCandPtr, CK_NoOp, Cand.TypedAddr, nullptr, VK_PRValue,
                FPOptionsOverride());
            Expr *Eq = BinaryOperator::Create(Ctx, CastBack, CandConst, BO_EQ, Ctx.BoolTy,
                                              VK_PRValue, OK_Ordinary, Loc, FPOptionsOverride());
            std::vector<Stmt *> Probe(Prefix.begin(), Prefix.end());
            Probe.push_back(ReturnStmt::Create(Ctx, Loc, Eq, nullptr));
            CompoundStmt *ProbeBody = CompoundStmt::Create(Ctx, Probe, FPOptionsOverride(), Loc, Loc);
            Expr::EvalResult PRes;
            llvm::SmallVector<PartialDiagnosticAt, 2> PNotes;
            if (evalSynthFunc(Ctx, Ctx.BoolTy, ProbeBody, LiveVars, PRes, PNotes) &&
                PRes.Val.isInt() && PRes.Val.getInt().getBoolValue()) {
              return llvm::json::Object{{"kind", "pointer"}, {"target", Cand.Label}};
            }
          }
        }
        return llvm::json::Object{{"kind", "pointer"}, {"target", Matched.Label}};
      }
    }

    // Probe one-past-the-end candidates individually (either InBounds returned -1 or failed
    // because the subject itself is a one-past-the-end pointer compared against another object).
    for (size_t Ci : OnePastCands) {
      Expr *Eq = BinaryOperator::Create(Ctx, VoidSubject, Cands[Ci].VoidAddr, BO_EQ, Ctx.BoolTy,
                                        VK_PRValue, OK_Ordinary, Loc, FPOptionsOverride());
      std::vector<Stmt *> Probe(Prefix.begin(), Prefix.end());
      Probe.push_back(ReturnStmt::Create(Ctx, Loc, Eq, nullptr));
      CompoundStmt *ProbeBody = CompoundStmt::Create(Ctx, Probe, FPOptionsOverride(), Loc, Loc);
      Expr::EvalResult PRes;
      llvm::SmallVector<PartialDiagnosticAt, 2> PNotes;
      if (evalSynthFunc(Ctx, Ctx.BoolTy, ProbeBody, LiveVars, PRes, PNotes) &&
          PRes.Val.isInt() && PRes.Val.getInt().getBoolValue()) {
        return llvm::json::Object{
            {"kind", "pointer"},
            {"target", Cands[Ci].Label},
            {"onePastEnd", true},
        };
      }
    }

    if (!InBoundsOk) {
      return llvm::json::Object{
          {"kind", "uninit_or_err"},
          {"notes", formatNotes(Notes, Ctx)},
      };
    }
    return llvm::json::Object{{"kind", "pointer"}, {"target", "<unknown>"}};
  }

  llvm::json::Value evalLValue(ASTContext &Ctx, const std::vector<Stmt *> &Prefix,
                               Expr *LVal, QualType QT,
                               const std::vector<VarDecl *> &LiveVars,
                               SourceLocation Loc) {
    if (QT->isReferenceType()) {
      return evalPointerExpr(Ctx, Prefix, LVal, QT, true, LiveVars, Loc);
    }
    if (QT->isPointerType()) {
      return evalPointerExpr(Ctx, Prefix, LVal, QT, false, LiveVars, Loc);
    }
    if (const auto *CAT = Ctx.getAsConstantArrayType(QT)) {
      uint64_t N = CAT->getZExtSize();
      QualType ElemT = CAT->getElementType();
      llvm::json::Array Elts;
      for (uint64_t k = 0; k < N && k < kMaxArrayElements; ++k) {
        Expr *Decay = ImplicitCastExpr::Create(
            Ctx, Ctx.getPointerType(ElemT), CK_ArrayToPointerDecay, LVal, nullptr,
            VK_PRValue, FPOptionsOverride());
        Expr *Idx = IntegerLiteral::Create(
            Ctx, llvm::APInt(64, k), Ctx.UnsignedLongTy, Loc);
        Expr *Sub = new (Ctx) ArraySubscriptExpr(
            Decay, Idx, ElemT, VK_LValue, OK_Ordinary, Loc);
        Elts.push_back(evalLValue(Ctx, Prefix, Sub, ElemT, LiveVars, Loc));
      }
      llvm::json::Object Out{{"kind", "array"}, {"length", static_cast<int64_t>(N)}, {"elements", std::move(Elts)}};
      if (N > kMaxArrayElements) Out["truncated"] = true;
      return Out;
    }
    if (typeContainsPointer(QT, Ctx)) {
      if (const auto *RD = QT->getAsCXXRecordDecl()) {
        llvm::json::Object Fields;
        for (const FieldDecl *FD : RD->fields()) {
          MemberExpr *ME = MemberExpr::CreateImplicit(
              Ctx, LVal, false, const_cast<FieldDecl *>(FD), FD->getType(),
              VK_LValue, OK_Ordinary);
          Fields[FD->getNameAsString()] = evalLValue(Ctx, Prefix, ME, FD->getType(), LiveVars, Loc);
        }
        return llvm::json::Object{{"kind", "struct"}, {"fields", std::move(Fields)}};
      }
    }

    std::vector<Stmt *> ReadStmts(Prefix.begin(), Prefix.end());
    Expr *RVal = ImplicitCastExpr::Create(
        Ctx, QT.getUnqualifiedType(), CK_LValueToRValue, LVal, nullptr,
        VK_PRValue, FPOptionsOverride());
    ReadStmts.push_back(ReturnStmt::Create(Ctx, Loc, RVal, nullptr));
    CompoundStmt *ReadBody = CompoundStmt::Create(
        Ctx, ReadStmts, FPOptionsOverride(), Loc, Loc);
    Expr::EvalResult RRes;
    llvm::SmallVector<PartialDiagnosticAt, 4> RNotes;
    if (evalSynthFunc(Ctx, QT.getUnqualifiedType(), ReadBody, LiveVars, RRes, RNotes)) {
      return formatAPValue(RRes.Val, QT, Ctx);
    }
    return llvm::json::Object{
        {"kind", "uninit_or_err"},
        {"notes", formatNotes(RNotes, Ctx)},
    };
  }

public:
  explicit CourseEvalConsumer(bool PerStmt) : PerStatement(PerStmt) {}

  void HandleTranslationUnit(ASTContext &Ctx) override {
    auto T0 = std::chrono::steady_clock::now();
    const SourceManager &SM = Ctx.getSourceManager();
    TranslationUnitDecl *TU = Ctx.getTranslationUnitDecl();

    llvm::json::Object Output;
    llvm::json::Array Layouts;
    FunctionDecl *MainFD = nullptr;
    int64_t HelperCount = 0;

    for (Decl *D : TU->decls()) {
      if (!SM.isInMainFile(SM.getExpansionLoc(D->getLocation()))) continue;
      if (auto *FD = dyn_cast<FunctionDecl>(D)) {
        if (FD->hasBody()) {
          FD->setConstexprKind(ConstexprSpecKind::Constexpr);
          if (FD->getNameAsString() == "main") {
            MainFD = FD;
          } else {
            ++HelperCount;
          }
        }
      } else if (auto *RD = dyn_cast<CXXRecordDecl>(D)) {
        if (RD->isCompleteDefinition() && !RD->isImplicit()) {
          Layouts.push_back(formatRecordLayout(RD, Ctx));
        }
      }
    }
    Output["layouts"] = std::move(Layouts);
    Output["helperFunctions"] = HelperCount;

    if (!MainFD || !isa<CompoundStmt>(MainFD->getBody())) {
      Output["hasMain"] = false;
      llvm::outs() << llvm::json::Value(std::move(Output)) << "\n";
      return;
    }
    Output["hasMain"] = true;

    auto *MainBody = cast<CompoundStmt>(MainFD->getBody());
    std::vector<VarDecl *> AllMainVars;
    collectLocalDecls(MainBody, AllMainVars);
    llvm::json::Array LocalLayouts;
    for (Stmt *S : MainBody->body()) {
      if (auto *DS = dyn_cast<DeclStmt>(S)) {
        for (Decl *D : DS->decls()) {
          if (auto *RD = dyn_cast<CXXRecordDecl>(D)) {
            if (RD->isCompleteDefinition() && !RD->isImplicit()) {
              LocalLayouts.push_back(formatRecordLayout(RD, Ctx));
            }
          }
        }
      }
    }
    if (!LocalLayouts.empty()) Output["localLayouts"] = std::move(LocalLayouts);

    {
      std::vector<Stmt *> WholeStmts(MainBody->body_begin(), MainBody->body_end());
      SourceLocation EndLoc = MainBody->getRBracLoc();
      if (WholeStmts.empty() || !isa<ReturnStmt>(WholeStmts.back())) {
        Expr *Zero = IntegerLiteral::Create(Ctx, llvm::APInt(32, 0, true), Ctx.IntTy, EndLoc);
        WholeStmts.push_back(ReturnStmt::Create(Ctx, EndLoc, Zero, nullptr));
      }
      CompoundStmt *WrappedBody = CompoundStmt::Create(
          Ctx, WholeStmts, FPOptionsOverride(), MainBody->getLBracLoc(), EndLoc);
      Expr::EvalResult Res;
      llvm::SmallVector<PartialDiagnosticAt, 8> Notes;
      bool Ok = evalSynthFunc(Ctx, Ctx.IntTy, WrappedBody, AllMainVars, Res, Notes);
      Output["wholeMainOk"] = Ok;
      if (Ok) {
        Output["wholeMainReturn"] = formatAPValue(Res.Val, Ctx.IntTy, Ctx);
      } else {
        Output["wholeMainNotes"] = formatNotes(Notes, Ctx);
      }
    }

    if (PerStatement) {
      llvm::json::Array StmtResults;
      std::vector<Stmt *> Prefix;
      std::vector<VarDecl *> LiveVars;
      unsigned stmtIndex = 0;

      for (Stmt *S : MainBody->body()) {
        Prefix.push_back(S);
        if (auto *DS = dyn_cast<DeclStmt>(S)) {
          for (Decl *D : DS->decls()) {
            if (auto *VD = dyn_cast<VarDecl>(D)) {
              LiveVars.push_back(VD);
            }
          }
        }
        std::vector<VarDecl *> PrefixVars;
        for (Stmt *PS : Prefix) collectLocalDecls(PS, PrefixVars);

        SourceLocation EndLoc = S->getEndLoc();
        auto runCheckWithFallback = [&](int64_t FallbackVal, Expr::EvalResult &OutRes,
                                        llvm::SmallVectorImpl<PartialDiagnosticAt> &OutNotes) {
          std::vector<Stmt *> CheckStmts(Prefix.begin(), Prefix.end());
          Expr *Fallback = IntegerLiteral::Create(
              Ctx, llvm::APInt(32, static_cast<uint64_t>(FallbackVal), true), Ctx.IntTy, EndLoc);
          CheckStmts.push_back(ReturnStmt::Create(Ctx, EndLoc, Fallback, nullptr));
          CompoundStmt *CheckBody = CompoundStmt::Create(
              Ctx, CheckStmts, FPOptionsOverride(), MainBody->getLBracLoc(), EndLoc);
          return evalSynthFunc(Ctx, Ctx.IntTy, CheckBody, PrefixVars, OutRes, OutNotes);
        };

        Expr::EvalResult CheckRes0;
        llvm::SmallVector<PartialDiagnosticAt, 8> CheckNotes;
        bool StmtOk = runCheckWithFallback(0, CheckRes0, CheckNotes);

        llvm::json::Object StmtEntry{
            {"index", static_cast<int64_t>(stmtIndex)},
            {"ok", StmtOk},
        };
        if (!StmtOk) {
          StmtEntry["notes"] = formatNotes(CheckNotes, Ctx);
          StmtResults.push_back(std::move(StmtEntry));
          break;
        }

        // Detect whether execution returned early inside Prefix (top-level or nested ReturnStmt):
        // if appending fallback `return 0` vs `return 1` yields the same value, Prefix returned
        // before reaching the appended fallback, so stop instead of misreading variables or running
        // unreachable statements.
        bool ReturnedEarly = isa<ReturnStmt>(S);
        if (!ReturnedEarly && stmtContainsReturn(S)) {
          Expr::EvalResult CheckRes1;
          llvm::SmallVector<PartialDiagnosticAt, 4> Notes1;
          if (runCheckWithFallback(1, CheckRes1, Notes1) &&
              CheckRes0.Val.isInt() && CheckRes1.Val.isInt() &&
              CheckRes0.Val.getInt() == CheckRes1.Val.getInt()) {
            ReturnedEarly = true;
          }
        }

        if (ReturnedEarly) {
          StmtEntry["returned"] = true;
          StmtEntry["returnValue"] = formatAPValue(CheckRes0.Val, Ctx.IntTy, Ctx);
          StmtResults.push_back(std::move(StmtEntry));
          break;
        }

        llvm::json::Object VarValues;
        for (VarDecl *VD : LiveVars) {
          QualType QT = VD->getType();
          QualType NonRef = QT.getNonReferenceType();
          Expr *DR = DeclRefExpr::Create(Ctx, NestedNameSpecifierLoc(), EndLoc, VD,
                                         false, EndLoc, NonRef, VK_LValue);
          VarValues[VD->getNameAsString()] = evalLValue(Ctx, Prefix, DR, QT, PrefixVars, EndLoc);
        }
        StmtEntry["vars"] = std::move(VarValues);
        StmtResults.push_back(std::move(StmtEntry));
        ++stmtIndex;
      }
      Output["statements"] = std::move(StmtResults);
    }

    auto T1 = std::chrono::steady_clock::now();
    Output["evalUs"] = static_cast<int64_t>(
        std::chrono::duration_cast<std::chrono::microseconds>(T1 - T0).count());
    llvm::outs() << llvm::json::Value(std::move(Output)) << "\n";
  }
};

class CourseEvalAction : public ASTFrontendAction {
  bool PerStatement;

public:
  explicit CourseEvalAction(bool PerStmt) : PerStatement(PerStmt) {}

  std::unique_ptr<ASTConsumer> CreateASTConsumer(CompilerInstance &CI,
                                                 llvm::StringRef InFile) override {
    return std::make_unique<CourseEvalConsumer>(PerStatement);
  }
};

} // namespace

int main(int argc, char **argv) {
  bool astDump = false;
  std::string astDumpFilter;
  bool dumpTokens = false;
  bool dumpRecordLayoutsComplete = false;
  bool preprocess = false;
  bool dumpMacros = false;
  bool courseEval = false;
  bool courseEvalPerStmt = false;
  std::string inputPath;
  // The language options come from the caller, shared with the native frontend.
  std::vector<const char *> languageArgs;

  for (int i = 1; i < argc; ++i) {
    llvm::StringRef arg(argv[i]);
    if (arg == "-Xclang" && i + 1 < argc) {
      llvm::StringRef xarg(argv[++i]);
      if (xarg == "-ast-dump=json") {
        astDump = true;
      } else if (xarg.starts_with("-ast-dump-filter=")) {
        astDumpFilter = xarg.str();
      } else if (xarg == "-dump-tokens") {
        dumpTokens = true;
      } else if (xarg == "-fdump-record-layouts-complete") {
        dumpRecordLayoutsComplete = true;
      } else if (xarg == "-course-eval") {
        courseEval = true;
      } else if (xarg == "-course-eval-per-stmt") {
        courseEval = true;
        courseEvalPerStmt = true;
      }
    } else if (arg == "-E") {
      preprocess = true;
    } else if (arg == "-dD") {
      dumpMacros = true;
    } else if (arg.starts_with("-std=") || arg.starts_with("-W") || arg.starts_with("-D")) {
      languageArgs.push_back(argv[i]);
    } else if (arg == "-" || !arg.starts_with("-")) {
      inputPath = arg.str();
    }
  }

  if (inputPath.empty()) {
    llvm::errs() << "error: no input file\n";
    llvm::errs().flush();
    return 1;
  }

  auto BufOrErr = llvm::MemoryBuffer::getFileOrSTDIN(inputPath);
  if (!BufOrErr) {
    llvm::errs() << "error: could not read " << inputPath << "\n";
    llvm::errs().flush();
    return 1;
  }
  std::string sourceContent = (*BufOrErr)->getBuffer().str();

  // Only enable constexpr mock std::ostream when the course-eval action is selected;
  // other actions always see the standard non-constexpr ostream declaration.
  bool useConstexprOstream = courseEval && !preprocess && !dumpTokens && !astDump;
  std::string virtualStdHeader = std::string(kVirtualStdHeaderPrefix) +
                                 (useConstexprOstream ? kVirtualStdOstreamConstexpr
                                                      : kVirtualStdOstreamStandard) +
                                 kVirtualStdHeaderSuffix;

  auto VFS = llvm::makeIntrusiveRefCnt<llvm::vfs::InMemoryFileSystem>();
  for (const char *header : {"iostream", "cstdint", "cstddef", "stdint.h", "stddef.h"}) {
    VFS->addFile(std::string("/virtual/include/") + header, 0,
                 llvm::MemoryBuffer::getMemBufferCopy(virtualStdHeader));
  }
  VFS->addFile("/virtual/include/array", 0,
               llvm::MemoryBuffer::getMemBuffer(kVirtualArrayHeader));
  VFS->addFile("/virtual/source.cpp", 0,
               llvm::MemoryBuffer::getMemBuffer(sourceContent));

  std::vector<const char *> cc1Args = {
      "-triple",
      "x86_64-unknown-linux-gnu",
      preprocess ? "-E" : "-fsyntax-only",
      "-nostdsysteminc",
      "-nobuiltininc",
      "-isystem",
      "/virtual/include",
  };
  cc1Args.insert(cc1Args.end(), languageArgs.begin(), languageArgs.end());
  if (dumpMacros) {
    cc1Args.push_back("-dD");
  }
  if (dumpTokens) {
    // As the driver does for -H: the virtual headers are system headers.
    cc1Args.push_back("-H");
    cc1Args.push_back("-sys-header-deps");
  }
  if (astDump) {
    cc1Args.push_back("-ast-dump=json");
  }
  if (!astDumpFilter.empty()) {
    cc1Args.push_back(astDumpFilter.c_str());
  }
  if (dumpRecordLayoutsComplete) {
    cc1Args.push_back("-fdump-record-layouts-complete");
  }
  cc1Args.push_back("/virtual/source.cpp");

  auto DiagOpts = std::make_unique<clang::DiagnosticOptions>();
  DiagOpts->ShowColors = false;
  auto *DiagClient = new clang::TextDiagnosticPrinter(llvm::errs(), *DiagOpts);
  auto Diags = llvm::makeIntrusiveRefCnt<clang::DiagnosticsEngine>(
      llvm::makeIntrusiveRefCnt<clang::DiagnosticIDs>(), *DiagOpts, DiagClient);

  auto Invocation = std::make_shared<clang::CompilerInvocation>();
  if (!clang::CompilerInvocation::CreateFromArgs(*Invocation, cc1Args, *Diags)) {
    llvm::outs().flush();
    llvm::errs().flush();
    return 1;
  }

  clang::CompilerInstance Clang(Invocation);
  Clang.setDiagnostics(Diags.get());
  Clang.createFileManager(VFS);
  Clang.createSourceManager(Clang.getFileManager());

  std::unique_ptr<clang::FrontendAction> Act;
  if (preprocess) {
    // Writes to standard output, as no output file is named.
    Act = std::make_unique<clang::PrintPreprocessedAction>();
  } else if (dumpTokens) {
    Act = std::make_unique<clang::DumpTokensAction>();
  } else if (astDump) {
    Act = std::make_unique<clang::ASTDumpAction>();
  } else if (courseEval) {
    Act = std::make_unique<CourseEvalAction>(courseEvalPerStmt);
  } else {
    Act = std::make_unique<clang::SyntaxOnlyAction>();
  }

  bool ok = Clang.ExecuteAction(*Act);
  llvm::outs().flush();
  llvm::errs().flush();
  return ok ? 0 : 1;
}
